import { runCli, loadCoreDatasets } from "./lib/load-data.mjs";
import { VALID_RULE_TYPES, createEmptyBuckets, indexRulesIntoBuckets } from "./lib/schedule-buckets.mjs";
import {
  lookupDayBucketIds,
  hasDateSpecificOccasionFromBuckets,
  hasDateSpecificOccasion
} from "../../assets/js/day-buckets.js";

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

    if (item.entry_kind === "structural_note" || item.entry_kind === "reference_note") {
      excludedStructuralNotes.push(id);
      errors.push(`ID ${id}: ${item.entry_kind} must not have calendar_rules in data/calendar_schedule.json`);
      continue;
    }

    indexedPracticeCount++;
    indexRulesIntoBuckets(expected, id, rules, { errors });
  }

  // Verify structural_note and reference_note entries did not leak into hijri_day_buckets.json
  // and every scheduled entry in hijri_day_buckets.json is a complete practice
  const actualBucketIds = collectAllBucketIds(buckets);
  for (const item of full) {
    if (item.entry_kind === "structural_note" || item.entry_kind === "reference_note") {
      if (schedule[String(item.id)] !== undefined) {
        errors.push(`ID ${item.id} (${item.entry_kind}): must be excluded from data/calendar_schedule.json`);
      }
      if (actualBucketIds.has(item.id)) {
        errors.push(`ID ${item.id} (${item.entry_kind}): must be excluded from data/hijri_day_buckets.json`);
      }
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
  if (!hasInBucket("hijri_month", "8", "eve_after_sunset", 121) || !hasInBucket("hijri_month", "8", "daytime", 121)) {
    errors.push("ID 121 (Al-Munajat al-Sha'baniyyah): must be indexed in hijri_month['8'] for both eve_after_sunset and daytime");
  }
  if (
    !hasInBucket("hijri", "8-15", "eve_after_sunset", 120) ||
    !hasInBucket("hijri_month", "8", "daytime", 120) ||
    hasInBucket("hijri_month", "8", "eve_after_sunset", 120)
  ) {
    errors.push("ID 120 (Shaban Salawat): must be indexed in hijri['8-15'].eve_after_sunset and hijri_month['8'].daytime, and excluded from hijri_month['8'].eve_after_sunset");
  }
  const shaban14Res = lookupDayBucketIds(buckets, 8, 14, 29, 4, 1, 21);
  if (shaban14Res.eveIds.includes(120) || !shaban14Res.dayIds.includes(120)) {
    errors.push("ID 120 (Shaban Salawat): must remain absent from non-15 Shaban eveIds (8-14) while staying in dayIds");
  }
  const shaban15Res = lookupDayBucketIds(buckets, 8, 15, 29, 5, 1, 22);
  if (!shaban15Res.eveIds.includes(120) || !shaban15Res.dayIds.includes(120)) {
    errors.push("ID 120 (Shaban Salawat): must appear in both eveIds and dayIds on 15 Shaban (8-15)");
  }
  if (!hasInBucket("hijri_month", "9", "eve_after_sunset", 134) || !hasInBucket("hijri_month", "9", "daytime", 134)) {
    errors.push("ID 134 (Dua al-Hajj): must be indexed in hijri_month['9'] for both eve_after_sunset and daytime");
  }
  if (schedule["143"] !== undefined || hasInBucket("hijri_month", "9", "eve_after_sunset", 143)) {
    errors.push("ID 143 (duplicate Dua Abi Hamzah): must not be scheduled in calendar_schedule.json or hijri_month['9'].eve_after_sunset");
  }
  if (!hasInBucket("hijri_month", "7", "daytime", 95)) {
    errors.push("ID 95 (Rajab virtue/practice): must be indexed in hijri_month['7'].daytime");
  }
  if (!hasInBucket("hijri_month", "2", "daytime", 197)) {
    errors.push("ID 197 (Safar supplication): must be indexed in hijri_month['2'].daytime");
  }
  if (schedule["402"] !== undefined || actualBucketIds.has(402)) {
    errors.push("ID 402 (structural_note): must be excluded from calendar_schedule.json and hijri_day_buckets.json");
  }

  // Solar range runtime regression checks (using synthetic solar_range fixture since ID 211 is an anytime practice with no calendar_rules)
  // plus single-day solar occasion (Nowruz ID 210) and ID 211 exclusion checks
  if (schedule["211"] !== undefined || actualBucketIds.has(211)) {
    errors.push("ID 211 (Nisan water anytime practice): must be excluded from calendar_schedule.json and hijri_day_buckets.json");
  }
  if (!hasInBucket("solar_date", "3-21", "daytime", 210)) {
    errors.push("ID 210 (Nowruz): must remain indexed in solar_date['3-21'].daytime");
  }
  const solarDateKeys = Object.keys(buckets.solar_date || {});
  if (solarDateKeys.includes("4-14") || solarDateKeys.includes("5-13")) {
    errors.push(`buckets.solar_date must not contain Nisan span keys (got keys: ${JSON.stringify(solarDateKeys)})`);
  }

  // Boundary lookup & calendar dot checks (using synthetic solar_range bucket for 4-14..5-13 and live Nowruz 3-21)
  const synthSolarRangeId = 99211;
  const synthBuckets = {
    ...buckets,
    solar_range: {
      ...(buckets.solar_range || {}),
      "4-14..5-13": { eve_after_sunset: [], daytime: [synthSolarRangeId] }
    }
  };
  const nisanBoundaries = [
    { gMonth: 4, gDay: 10, expectMatch: false, label: "4-10 (before Nisan)" },
    { gMonth: 4, gDay: 14, expectMatch: true, label: "4-14 (Nisan start)" },
    { gMonth: 5, gDay: 13, expectMatch: true, label: "5-13 (Nisan end)" },
    { gMonth: 5, gDay: 14, expectMatch: false, label: "5-14 (after Nisan)" }
  ];
  for (const bnd of nisanBoundaries) {
    const res = lookupDayBucketIds(synthBuckets, 6, 10, 29, 2, bnd.gMonth, bnd.gDay);
    if (res.dayIds.includes(synthSolarRangeId) !== bnd.expectMatch) {
      errors.push(`lookupDayBucketIds(${bnd.label}): expected synthetic solar_range ID present=${bnd.expectMatch}, got ${res.dayIds.includes(synthSolarRangeId)}`);
    }
  }
  const nowruzRes = lookupDayBucketIds(buckets, 6, 10, 29, 2, 3, 21);
  if (!nowruzRes.dayIds.includes(210)) {
    errors.push("lookupDayBucketIds(3-21 Nowruz): expected ID 210 in dayIds");
  }

  // Verify solar_range produces 0 calendar dots (no 30 consecutive dots), while Nowruz 3-21 produces a dot
  const nisanDotDays = [];
  for (let d = 14; d <= 30; d++) {
    if (hasDateSpecificOccasionFromBuckets(synthBuckets, 6, 10, 29, 2, 4, d)) nisanDotDays.push(`4-${d}`);
  }
  for (let d = 1; d <= 13; d++) {
    if (hasDateSpecificOccasionFromBuckets(synthBuckets, 6, 10, 29, 2, 5, d)) nisanDotDays.push(`5-${d}`);
  }
  if (nisanDotDays.length !== 0) {
    errors.push(`solar_range must not paint calendar occasion dots (got ${nisanDotDays.length} dotted days: ${nisanDotDays.slice(0, 5).join(", ")})`);
  }
  if (!hasDateSpecificOccasionFromBuckets(buckets, 6, 10, 29, 2, 3, 21)) {
    errors.push("Nowruz (3-21) must paint a calendar occasion dot via hasDateSpecificOccasionFromBuckets");
  }
  const synthSolarRangeItem = {
    id: synthSolarRangeId,
    entry_kind: "practice",
    content_status: "complete",
    calendar_rules: [{ type: "solar_range", start_month: 4, start_day: 14, end_month: 5, end_day: 13 }]
  };
  const synthSchedule = { ...schedule, [String(synthSolarRangeId)]: synthSolarRangeItem.calendar_rules };
  if (hasDateSpecificOccasion([synthSolarRangeItem], 1448, 6, 10, 29, 2, 4, 14, synthSchedule) || hasDateSpecificOccasion([synthSolarRangeItem], 1448, 6, 10, 29, 2, 4, 14, null)) {
    errors.push("solar_range item must not report a date-specific calendar dot via hasDateSpecificOccasion on 4-14");
  }
  const item210 = fullById.get("210");
  if (item210) {
    if (!hasDateSpecificOccasion([item210], 1448, 6, 10, 29, 2, 3, 21, schedule) || !hasDateSpecificOccasion([item210], 1448, 6, 10, 29, 2, 3, 21, null)) {
      errors.push("ID 210 (Nowruz) must report a date-specific calendar dot via hasDateSpecificOccasion on 3-21");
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

await runCli(import.meta.url, validateScheduleBuckets);
