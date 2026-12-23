/**
 * Consolidated Schedule, Occasions & Fasting Taxonomy Validator:
 * 1. Schedule day-bucket compilation & lookup (check-schedule-buckets)
 * 2. Worship schedule chronological ordering (check-schedule-ordering)
 * 3. Occasion fallback & cache key behavior (check-occasion-fallback)
 * 4. Major Hijri occasion notification routing & focus URLs (check-occasion-notification-routing)
 * 5. Fasting taxonomy, canonical shelves, deed canonical_id resolution & contextual tasbih (check-fasting-taxonomy)
 */
import { runCli, loadCoreDatasets, readJson, readText, createAssert } from "./lib/load-data.mjs";
import { VALID_RULE_TYPES, collectBucketIds, createEmptyBuckets, indexRulesIntoBuckets } from "./lib/schedule-buckets.mjs";
import { createMockDocument, withMockEnv, withWorshipEnv, createMockStorage, runInVmSandbox, BAGHDAD_COORDS, BAGHDAD_TZ } from "./lib/mocks.mjs";
import TzDate from "../../assets/js/tz-date.js";
import AstroEngine from "../../assets/js/astro-engine.js";
const PrayerTiming = AstroEngine;
import WorshipSchedule from "../../assets/js/worship-schedule.js";
import { lookupDayBucketIds } from "../../assets/js/day-buckets.js";
import {
  state,
  coreHooks,
  ALERT_CATCHUP_MS,
  CANONICAL_SHELF_ORDER,
  TIMER_FILTER_DEFS,
  normalizeTimerFilters,
  normAr,
  getOrComputeItemNormField
} from "../../assets/js/state.js";
import { addHijriDays } from "../../assets/js/core-app.js";
import {
  countFastedDays,
  getWorshipDayFastingStatus,
  setWorshipDayFastingStatus
} from "../../assets/js/worship-history.js";
import { renderTrackerChecklist } from "../../assets/js/pages/tracker.js";
import { getCanonicalShelf, precomputeSearchFields, getItemSearchFields, computeItemSearchFields } from "../../assets/js/search-helpers.js";
import { getWorshipCacheKey, isWorshipCacheValid, resolveExecutionWindow, classifyWorshipItem, buildWorshipStations, worshipCache } from "../../assets/js/worship-engine.js";
import { CORE_STATION_GUIDES } from "../../assets/js/pages/times-interactions.js";
import {
  MAJOR_HIJRI_OCCASION_MAP,
  buildHijriOccasionFocusUrl,
  buildAlertStations,
  buildSwSchedulePayload
} from "../../assets/js/alert-sync.js";
import {
  TASBIH_PRESETS,
  TASBIH_PRESET_ORDER,
  TASBIH_PRESET_GROUPS,
  TASBIH_GROUP_DEFS,
  DEED_TASBIH_PRESETS,
  TASBIH_PRESET_GUIDE,
  getTasbihPresetGuide,
  getContextualTasbihPresetIds
} from "../../assets/js/tasbih-state.js";

function normBucket(b) {
  if (!b || typeof b !== "object") return null;
  const eve = Array.isArray(b.eve_after_sunset) ? [...b.eve_after_sunset].sort((a, c) => a - c) : null;
  const day = Array.isArray(b.daytime) ? [...b.daytime].sort((a, c) => a - c) : null;
  return { eve, day };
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
  const actualBucketIds = collectBucketIds(buckets);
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
  for (const rajabWhiteKey of ["7-13", "7-14", "7-15"]) {
    if (!hasInBucket("hijri", rajabWhiteKey, "daytime", 110)) {
      errors.push(`ID 110 (Rajab White Days): missing from hijri['${rajabWhiteKey}'].daytime`);
    }
  }
  for (const shabanWhiteKey of ["8-13", "8-14", "8-15"]) {
    if (!hasInBucket("hijri", shabanWhiteKey, "eve_after_sunset", 125)) {
      errors.push(`ID 125 (Shaban White Nights): missing from hijri['${shabanWhiteKey}'].eve_after_sunset`);
    }
  }
  if (!hasInBucket("hijri_last_day", "9", "daytime", 175)) {
    errors.push("ID 175 (Last day of Ramadan): missing from hijri_last_day['9'].daytime");
  }
  if (!hasInBucket("hijri", "12-9", "eve_after_sunset", 262) || !hasInBucket("hijri", "12-9", "daytime", 262)) {
    errors.push("ID 262 (Ziyarat Imam Husayn on Arafah): must be indexed in hijri['12-9'] for both eve_after_sunset and daytime");
  }
  if (!hasInBucket("hijri_month", "9", "eve_after_sunset", 134) || !hasInBucket("hijri_month", "9", "daytime", 134)) {
    errors.push("ID 134 (Dua al-Hajj): must be indexed in hijri_month['9'] for both eve_after_sunset and daytime");
  }
  if (schedule["143"] !== undefined || hasInBucket("hijri_month", "9", "eve_after_sunset", 143)) {
    errors.push("ID 143 (duplicate Dua Abi Hamzah): must not be scheduled in calendar_schedule.json or hijri_month['9'].eve_after_sunset");
  }
  if (schedule["95"] !== undefined || actualBucketIds.has(95)) {
    errors.push("ID 95 (Rajab virtue reference_note): must be excluded from calendar_schedule.json and hijri_day_buckets.json");
  }
  if (!hasInBucket("hijri", "10-1", "daytime", 702)) {
    errors.push("ID 702 (أعمال يوم عيد الفطر): must be indexed in hijri['10-1'].daytime");
  }
  if (!hasInBucket("hijri_month", "2", "daytime", 197)) {
    errors.push("ID 197 (Safar supplication): must be indexed in hijri_month['2'].daytime");
  }
  if (schedule["402"] !== undefined || actualBucketIds.has(402)) {
    errors.push("ID 402 (structural_note): must be excluded from calendar_schedule.json and hijri_day_buckets.json");
  }

  // Solar range runtime regression checks for restored ID 211 (Nisan water 4-14..5-13)
  // plus single-day solar occasion (Nowruz ID 210)
  if (!Array.isArray(schedule["211"]) || !hasInBucket("solar_range", "4-14..5-13", "daytime", 211)) {
    errors.push("ID 211 (Nisan water): must be indexed in calendar_schedule.json and hijri_day_buckets.json solar_range['4-14..5-13'].daytime");
  }
  if (!hasInBucket("solar_date", "3-21", "daytime", 210)) {
    errors.push("ID 210 (Nowruz): must remain indexed in solar_date['3-21'].daytime");
  }
  const solarDateKeys = Object.keys(buckets.solar_date || {});
  if (solarDateKeys.includes("4-14") || solarDateKeys.includes("5-13")) {
    errors.push(`buckets.solar_date must not contain Nisan span keys (got keys: ${JSON.stringify(solarDateKeys)})`);
  }

  // Boundary lookup & date-specific occasion checks for live Nisan 4-14..5-13 and Nowruz 3-21
  const nisanBoundaries = [
    { gMonth: 4, gDay: 10, expectMatch: false, label: "4-10 (before Nisan)" },
    { gMonth: 4, gDay: 13, expectMatch: false, label: "4-13 (day before Nisan)" },
    { gMonth: 4, gDay: 14, expectMatch: true, label: "4-14 (Nisan start)" },
    { gMonth: 5, gDay: 13, expectMatch: true, label: "5-13 (Nisan end)" },
    { gMonth: 5, gDay: 14, expectMatch: false, label: "5-14 (after Nisan)" }
  ];
  for (const bnd of nisanBoundaries) {
    const res = lookupDayBucketIds(buckets, 6, 10, 29, 2, bnd.gMonth, bnd.gDay);
    if (res.dayIds.includes(211) !== bnd.expectMatch) {
      errors.push(`lookupDayBucketIds(${bnd.label}): expected ID 211 present=${bnd.expectMatch}, got ${res.dayIds.includes(211)}`);
    }
  }
  const nowruzRes = lookupDayBucketIds(buckets, 6, 10, 29, 2, 3, 21);
  if (!nowruzRes.dayIds.includes(210)) {
    errors.push("lookupDayBucketIds(3-21 Nowruz): expected ID 210 in dayIds");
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

function indexOfId(list, id) {
  return list.findIndex(st => st && st.id === id);
}

export function validateScheduleOrdering(datasets) {
  const { errors, assert } = createAssert();

  const full = datasets?.full ?? readJson("data/mafatih_full.json");
  const buckets = datasets?.buckets ?? readJson("data/calendar_schedule.json").buckets;
  const schedule = datasets?.schedule ?? readJson("data/calendar_schedule.json").rules;

  withWorshipEnv(
    {
      calcSettings: { ...PrayerTiming.DEFAULT_TIMING_SETTINGS },
      data: full,
      dailyItems: [],
      hijriDayBuckets: buckets,
      calendarSchedule: schedule,
      stateOverrides: {
        previewDate: null,
        showAsrFadila: false,
        showIshaOpt: false
      },
      stateKeys: ["hijri"]
    },
    () => {

    // 1. Default Ja'fari liturgical tartib on Baghdad 2026-12-17:
    //    dhuhr before asr, maghrib before isha in activeNow and upcoming
    const morningNow = new Date("2026-12-17T06:00:00Z"); // 09:00+03:00
    state.hijri = { year: 1448, month: 7, day: 7 };
    worshipCache.key = "";
    const morningStations = buildWorshipStations(morningNow);
    const morningPart = WorshipSchedule.partitionStations(morningNow, morningStations);
    const upDhuhr = indexOfId(morningPart.upcoming, "dhuhr");
    const upAsr = indexOfId(morningPart.upcoming, "asr");
    const upMaghrib = indexOfId(morningPart.upcoming, "maghrib");
    const upIsha = indexOfId(morningPart.upcoming, "isha");
    assert(upDhuhr !== -1 && upAsr !== -1 && upDhuhr < upAsr, `Morning upcoming must place dhuhr (${upDhuhr}) before asr (${upAsr})`);
    assert(upMaghrib !== -1 && upIsha !== -1 && upMaghrib < upIsha, `Morning upcoming must place maghrib (${upMaghrib}) before isha (${upIsha})`);

    const afternoonNow = new Date("2026-12-17T10:00:00Z"); // 13:00+03:00 (after Dhuhr)
    worshipCache.key = "";
    const afternoonStations = buildWorshipStations(afternoonNow);
    const afternoonPart = WorshipSchedule.partitionStations(afternoonNow, afternoonStations);
    const actDhuhr = indexOfId(afternoonPart.activeNow, "dhuhr");
    const actAsr = indexOfId(afternoonPart.activeNow, "asr");
    assert(actDhuhr !== -1 && actAsr !== -1 && actDhuhr < actAsr, `Afternoon activeNow must place dhuhr (${actDhuhr}) before asr (${actAsr})`);
    const aftUpMaghrib = indexOfId(afternoonPart.upcoming, "maghrib");
    const aftUpIsha = indexOfId(afternoonPart.upcoming, "isha");
    assert(aftUpMaghrib !== -1 && aftUpIsha !== -1 && aftUpMaghrib < aftUpIsha, `Afternoon upcoming must place maghrib (${aftUpMaghrib}) before isha (${aftUpIsha})`);

    // 2. Friday Eve (2026-12-17 after sunset -> Islamic Friday Eve, Rajab 1448)
    const fridayEveNow = new Date("2026-12-17T15:30:00Z"); // 18:30+03:00 (after Maghrib)
    state.hijri = { year: 1448, month: 7, day: 8 };
    worshipCache.key = "";
    const fridayEveStations = buildWorshipStations(fridayEveNow);
    const fridayEvePart = WorshipSchedule.partitionStations(fridayEveNow, fridayEveStations);
    const actMaghrib = indexOfId(fridayEvePart.activeNow, "maghrib");
    const actIsha = indexOfId(fridayEvePart.activeNow, "isha");
    assert(actMaghrib !== -1 && actIsha !== -1 && actMaghrib < actIsha, `Evening activeNow must place maghrib (${actMaghrib}) before isha (${actIsha})`);

    const eveAnytime = worshipCache.anytimeDeeds || [];
    assert(eveAnytime.length > 0, "Friday Eve anytimeDeeds must be non-empty");
    if (eveAnytime.length > 0) {
      let prevTier = 0;
      for (const st of eveAnytime) {
        const t = WorshipSchedule.getDeedSpecificityTier(st);
        assert(t >= prevTier, `Friday Eve anytimeDeeds tier ordering broken at ${st.id} (tier ${t} < prev ${prevTier})`);
        prevTier = t;
      }
    }

    // Friday Eve eve_deeds drawer ordering: weekly practice deeds (m-18, m-51) ahead of all-Rajab (m-105), numeric ID order (reference_notes m-17, m-394 excluded)
    const eveDeedsOnFri = fridayEveStations.filter(st => st.rawItem && st.parentStationId === "eve_deeds");
    const sortedFriEve = WorshipSchedule.sortDrawerDeeds(fridayEveNow, eveDeedsOnFri);
    const idx17 = indexOfId(sortedFriEve, "m-17");
    const idx18 = indexOfId(sortedFriEve, "m-18");
    const idx51 = indexOfId(sortedFriEve, "m-51");
    const idx394 = indexOfId(sortedFriEve, "m-394");
    const idx105 = indexOfId(sortedFriEve, "m-105");
    assert(idx17 === -1 && idx394 === -1, `Friday Eve eve_deeds must exclude reference_note virtue essays m-17 (${idx17}) and m-394 (${idx394})`);
    assert(idx18 !== -1 && idx51 !== -1, `Friday Eve eve_deeds should contain m-18 (${idx18}) and m-51 (${idx51})`);
    assert(idx105 !== -1, `Friday Eve in Rajab eve_deeds should contain all-Rajab m-105 (${idx105})`);
    if (idx18 !== -1 && idx51 !== -1 && idx105 !== -1) {
      assert(idx18 < idx51, `Friday Eve eve_deeds should order numeric IDs m-18 (${idx18}) < m-51 (${idx51})`);
      assert(idx51 < idx105, `Friday Eve eve_deeds should order weekly m-51 (${idx51}) ahead of all-Rajab m-105 (${idx105})`);
    }

    // 3. Friday daytime (2026-12-18): newly active weekly/occasion deeds at index 0 of anytimeDeeds
    const fridayDayNow = new Date("2026-12-18T07:00:00Z"); // 10:00+03:00
    state.hijri = { year: 1448, month: 7, day: 8 };
    worshipCache.key = "";
    buildWorshipStations(fridayDayNow);
    const fridayAnytime = worshipCache.anytimeDeeds || [];
    assert(fridayAnytime.length > 0, "Friday daytime anytimeDeeds must be non-empty");
    if (fridayAnytime.length > 0) {
      const firstTier = WorshipSchedule.getDeedSpecificityTier(fridayAnytime[0]);
      assert(firstTier < 5, `Friday daytime anytimeDeeds[0] (${fridayAnytime[0].id}) must be occasion/weekly (tier < 5), got tier=${firstTier}`);
    }

    // 4. 23 Ramadan (1448-09-23) eve_deeds drawer ordering: Laylat al-Qadr (m-164, m-173) ahead of all-Ramadan (m-130..m-139)
    const qadrEveNow = new Date("2027-03-01T16:30:00Z"); // 19:30+03:00 (after sunset)
    state.hijri = { year: 1448, month: 9, day: 23 };
    worshipCache.key = "";
    const qadrStations = buildWorshipStations(qadrEveNow);
    const qadrEveDeeds = WorshipSchedule.sortDrawerDeeds(
      qadrEveNow,
      qadrStations.filter(st => st.rawItem && st.parentStationId === "eve_deeds")
    );
    const idx164 = indexOfId(qadrEveDeeds, "m-164");
    const idx173 = indexOfId(qadrEveDeeds, "m-173");
    assert(idx164 !== -1 && idx173 !== -1, `23 Ramadan eve_deeds must include Laylat al-Qadr m-164 (${idx164}) and m-173 (${idx173})`);
    const allRamadanIndices = [];
    for (let id = 130; id <= 139; id++) {
      const idx = indexOfId(qadrEveDeeds, `m-${id}`);
      if (idx !== -1) allRamadanIndices.push({ id: `m-${id}`, idx });
    }
    assert(allRamadanIndices.length > 0, "23 Ramadan eve_deeds should include all-Ramadan deeds (m-130..m-139)");
    if (idx164 !== -1 && idx173 !== -1 && allRamadanIndices.length > 0) {
      const firstRamadan = allRamadanIndices.reduce((a, b) => (a.idx < b.idx ? a : b));
      assert(idx164 < firstRamadan.idx && idx173 < firstRamadan.idx,
        `23 Ramadan eve_deeds must place m-164 (${idx164}) and m-173 (${idx173}) ahead of ${firstRamadan.id} (${firstRamadan.idx})`);
    }

    // 5. Pre-Fajr ongoingNight.nightPrayer preservation across 23:59 -> 00:00 local time
    const najafCoords = { lat: 32.0, lng: 44.336 };
    for (const off of [60, 210, -30, 0]) {
      const prev2359 = new Date("2026-12-15T20:59:00Z"); // 23:59 Baghdad
      const next0000 = new Date("2026-12-15T21:00:00Z"); // 00:00 Baghdad (2026-12-16)
      const prevSched = AstroEngine.computeDaySchedule(najafCoords, prev2359, { method: "Jafari", adjustments: { nightPrayer: off } }, { timeZone: "Asia/Baghdad" });
      const nextSched = AstroEngine.computeDaySchedule(najafCoords, next0000, { method: "Jafari", adjustments: { nightPrayer: off } }, { timeZone: "Asia/Baghdad" });
      const ctx2359 = WorshipSchedule.resolveScheduleTimeContext({ now: prev2359, baseTimes: prevSched, nextBaseTimes: nextSched });
      const ctx0000 = WorshipSchedule.resolveScheduleTimeContext({ now: next0000, baseTimes: nextSched, prevBaseTimes: prevSched, ongoingSunnah: { middleOfTheNight: nextSched.ongoingNight.middleOfTheNight } });
      const layl2359 = WorshipSchedule.buildCoreWorshipStations({ ...ctx2359 }).find(s => s.id === "layl");
      const layl0000 = WorshipSchedule.buildCoreWorshipStations({ ...ctx0000 }).find(s => s.id === "layl");
      assert(layl2359 && layl0000 && layl2359.time.getTime() === layl0000.time.getTime(),
        `Pre-Fajr nightPrayer offset=${off}: layl jumped across 00:00 (${layl2359?.time?.toISOString()} -> ${layl0000?.time?.toISOString()})`);
    }

    // 6. Shuruq opt-in visibility under default filters (nawafil=false) & Dhuhr clamp in buildAlertSpecialStations
    const shuruqCore = WorshipSchedule.buildCoreWorshipStations({
      ...WorshipSchedule.resolveScheduleTimeContext({ now: fridayDayNow, baseTimes: AstroEngine.computeDaySchedule(najafCoords, fridayDayNow, { method: "Jafari" }, { timeZone: "Asia/Baghdad" }) }),
      showShuruq: true
    });
    const filteredShuruq = WorshipSchedule.filterWorshipSchedule(shuruqCore, null, [], WorshipSchedule.DEFAULT_TIMER_FILTERS);
    assert(filteredShuruq.coreStations.some(s => s.id === "shuruq"), "shuruq must stay visible under DEFAULT_TIMER_FILTERS when showShuruq=true");
    const tightSunrise = new Date("2026-12-15T06:50:00Z");
    const tightDhuhr = new Date("2026-12-15T06:55:00Z");
    const specialsClamped = WorshipSchedule.buildAlertSpecialStations(
      { fajr: new Date("2026-12-15T05:00:00Z"), sunrise: tightSunrise, dhuhr: tightDhuhr },
      { middleOfTheNight: new Date("2026-12-15T20:00:00Z") }
    );
    assert(specialsClamped.shuruq.time.getTime() === tightDhuhr.getTime(), "buildAlertSpecialStations must clamp shuruq to dayPt.dhuhr");

    // 7. Backward-compatible solar_range runtime matching & tier-4 specificity
    const synthBuckets = { solar_range: [{ start_month: 12, start_day: 25, end_month: 1, end_day: 5, daytime: [999], eve_after_sunset: [999] }] };
    assert(lookupDayBucketIds(synthBuckets, 7, 1, 30, 1, 1, 2).dayIds.includes(999), "lookupDayBucketIds must match year-wrapping solar_range");
    assert(!lookupDayBucketIds(synthBuckets, 7, 1, 30, 1, 2, 2).dayIds.includes(999), "lookupDayBucketIds must not match outside solar_range");
    const rangeTier = WorshipSchedule.getDeedSpecificityTier({ rawItem: { id: 999, execution_window: { recurrence: "annual", solar_range: { start_month: 3, start_day: 21, end_month: 4, end_day: 20 } } } });
    assert(rangeTier === 4, `solar_range deed must have specificity tier 4 (got ${rangeTier})`);
    // 8. 15 Sha'ban eve (1448-08-15, Baghdad 2027-01-22T15:30:00Z) vs non-15 Sha'ban eve:
    //    ID 120 (Shaban Salawat) appears in eve_deeds on 15 Sha'ban eve and stays absent on other Sha'ban eves
    const shaban15EveNow = new Date("2027-01-22T15:30:00Z"); // 18:30+03:00 (after sunset on 14 Sha'ban -> 15 Sha'ban eve)
    state.hijri = { year: 1448, month: 8, day: 15 };
    worshipCache.key = "";
    const shaban15Stations = buildWorshipStations(shaban15EveNow);
    const shaban15EveDeeds = shaban15Stations.filter(st => st.rawItem && st.parentStationId === "eve_deeds");
    assert(
      indexOfId(shaban15EveDeeds, "m-120") !== -1,
      "15 Sha'ban eve (1448-08-15) eve_deeds must include ID 120 (m-120 Shaban Salawat)"
    );

    const shaban14EveNow = new Date("2027-01-21T15:30:00Z"); // 18:30+03:00 (after sunset on 13 Sha'ban -> 14 Sha'ban eve)
    state.hijri = { year: 1448, month: 8, day: 14 };
    worshipCache.key = "";
    const shaban14Stations = buildWorshipStations(shaban14EveNow);
    const shaban14EveDeeds = shaban14Stations.filter(st => st.rawItem && st.parentStationId === "eve_deeds");
    assert(
      indexOfId(shaban14EveDeeds, "m-120") === -1,
      "Non-15 Sha'ban eve (1448-08-14) eve_deeds must not include ID 120 (m-120 Shaban Salawat)"
    );
    }
  );

  return {
    name: "schedule-ordering",
    ok: errors.length === 0,
    errors,
    summary: "Default Ja'fari tartib (dhuhr<asr, maghrib<isha), Friday/occasion anytimeDeeds priority, and 23 Ramadan / Friday Eve eve_deeds specificity ordering verified"
  };
}

function collectMafatihIds(stations, anytimeDeeds) {
  const ids = new Set();
  for (const st of stations || []) {
    if (st && st.rawItem && st.rawItem.id != null) ids.add(Number(st.rawItem.id));
  }
  for (const st of anytimeDeeds || []) {
    if (st && st.rawItem && st.rawItem.id != null) ids.add(Number(st.rawItem.id));
  }
  return ids;
}

function diffSets(expected, actual) {
  const missing = [...expected].filter(x => !actual.has(x)).sort((a, b) => a - b);
  const extra = [...actual].filter(x => !expected.has(x)).sort((a, b) => a - b);
  return { missing, extra };
}

export function validateOccasionFallback(datasets) {
  const { errors, assert } = createAssert();

  const full = datasets?.full ?? readJson("data/mafatih_full.json");
  const buckets = datasets?.buckets ?? readJson("data/calendar_schedule.json").buckets;
  const schedule = datasets?.schedule ?? readJson("data/calendar_schedule.json").rules;

  withWorshipEnv(
    {
      calcSettings: { ...PrayerTiming.DEFAULT_TIMING_SETTINGS },
      data: full,
      dailyItems: [],
      stateOverrides: {
        previewDate: null
      },
      stateKeys: ["hijriDayBuckets", "calendarSchedule", "hijri"]
    },
    () => {

    const scenarios = [
      {
        label: "Annual day (10 Muharram Ashura)",
        hijri: { year: 1448, month: 1, day: 10 },
        now: new Date("2026-06-25T07:00:00Z"), // 10:00+03:00 daytime
        expectMinCount: 1
      },
      {
        label: "Annual eve (23 Ramadan Laylat al-Qadr)",
        hijri: { year: 1448, month: 9, day: 23 },
        now: new Date("2027-03-01T16:30:00Z"), // 19:30+03:00 after sunset
        expectMinCount: 2
      },
      {
        label: "Monthly occasion (1st of month)",
        hijri: { year: 1448, month: 5, day: 1 },
        now: new Date("2026-10-12T07:00:00Z"), // 10:00+03:00 daytime
        expectMinCount: 1
      },
      {
        label: "Solar before Nisan (4-10)",
        hijri: { year: 1447, month: 10, day: 22 },
        now: new Date("2026-04-10T07:00:00Z"), // 10:00+03:00 daytime
        expectMinCount: 0,
        expectExcludeIds: [211]
      },
      {
        label: "Solar Nisan start (4-14)",
        hijri: { year: 1447, month: 10, day: 26 },
        now: new Date("2026-04-14T07:00:00Z"), // 10:00+03:00 daytime
        expectMinCount: 1,
        expectIncludeIds: [211]
      },
      {
        label: "Solar Nisan end (5-13)",
        hijri: { year: 1447, month: 11, day: 25 },
        now: new Date("2026-05-13T07:00:00Z"), // 10:00+03:00 daytime
        expectMinCount: 1,
        expectIncludeIds: [211]
      },
      {
        label: "Solar after Nisan (5-14)",
        hijri: { year: 1447, month: 11, day: 26 },
        now: new Date("2026-05-14T07:00:00Z"), // 10:00+03:00 daytime
        expectMinCount: 0,
        expectExcludeIds: [211]
      },
      {
        label: "Solar Nowruz (3-21)",
        hijri: { year: 1448, month: 10, day: 12 },
        now: new Date("2027-03-21T07:00:00Z"), // 10:00+03:00 daytime
        expectMinCount: 1,
        expectIncludeIds: [210]
      }
    ];

    for (const sc of scenarios) {
      state.hijri = { ...sc.hijri };

      // Mode A: Bucketed + schedule
      state.hijriDayBuckets = buckets;
      state.calendarSchedule = schedule;
      worshipCache.key = "";
      const stBucketed = buildWorshipStations(sc.now);
      const idsBucketed = collectMafatihIds(stBucketed, worshipCache.anytimeDeeds);

      // Mode B: Fallback (hijriDayBuckets = null) with populated calendarSchedule
      state.hijriDayBuckets = null;
      state.calendarSchedule = schedule;
      worshipCache.key = "";
      const stFallbackWithSched = buildWorshipStations(sc.now);
      const idsFallbackWithSched = collectMafatihIds(stFallbackWithSched, worshipCache.anytimeDeeds);

      const diffB = diffSets(idsBucketed, idsFallbackWithSched);
      const unexpectedExtraB = diffB.extra.filter(id => Boolean(schedule[String(id)]));
      assert(
        diffB.missing.length === 0 && unexpectedExtraB.length === 0,
        `${sc.label} fallback (with schedule) diverged from bucketed: missing=[${diffB.missing.join(",")}], extra=[${unexpectedExtraB.join(",")}]`
      );

      // Mode C: Fallback (hijriDayBuckets = null) with null calendarSchedule
      state.hijriDayBuckets = null;
      state.calendarSchedule = null;
      worshipCache.key = "";
      const stFallbackNoSched = buildWorshipStations(sc.now);
      const idsFallbackNoSched = collectMafatihIds(stFallbackNoSched, worshipCache.anytimeDeeds);

      const diffC = diffSets(idsBucketed, idsFallbackNoSched);
      const unexpectedExtraC = diffC.extra.filter(id => Boolean(schedule[String(id)]));
      assert(
        diffC.missing.length === 0 && unexpectedExtraC.length === 0,
        `${sc.label} fallback (null schedule) diverged from bucketed: missing=[${diffC.missing.join(",")}], extra=[${unexpectedExtraC.join(",")}]`
      );
      assert(
        idsFallbackNoSched.size >= sc.expectMinCount,
        `${sc.label} fallback (null schedule) surfaced too few items (${idsFallbackNoSched.size})`
      );
      for (const reqId of sc.expectIncludeIds || []) {
        assert(idsBucketed.has(reqId), `${sc.label} bucketed mode must include ID ${reqId}`);
        assert(idsFallbackWithSched.has(reqId), `${sc.label} fallback (with schedule) must include ID ${reqId}`);
        assert(idsFallbackNoSched.has(reqId), `${sc.label} fallback (null schedule) must include ID ${reqId}`);
      }
      for (const excId of sc.expectExcludeIds || []) {
        assert(!idsBucketed.has(excId), `${sc.label} bucketed mode must exclude ID ${excId}`);
        assert(!idsFallbackWithSched.has(excId), `${sc.label} fallback (with schedule) must exclude ID ${excId}`);
        assert(!idsFallbackNoSched.has(excId), `${sc.label} fallback (null schedule) must exclude ID ${excId}`);
      }
    }

    // Dedicated ew.eve_dates fallback parity check for ID 120 on 15 Shaban eve (v186)
    const shaban15EveNow = new Date("2027-01-22T16:30:00Z"); // 19:30+03:00 after sunset
    state.hijri = { year: 1448, month: 8, day: 15 };
    state.hijriDayBuckets = buckets;
    state.calendarSchedule = schedule;
    worshipCache.key = "";
    const shaban15Bucketed = collectMafatihIds(buildWorshipStations(shaban15EveNow), worshipCache.anytimeDeeds);
    state.hijriDayBuckets = null;
    state.calendarSchedule = null;
    worshipCache.key = "";
    const shaban15NoSched = collectMafatihIds(buildWorshipStations(shaban15EveNow), worshipCache.anytimeDeeds);
    assert(shaban15Bucketed.has(120), "15 Shaban eve bucketed mode must include ID 120");
    assert(shaban15NoSched.has(120), "15 Shaban eve fallback (null schedule) must include ID 120 via ew.eve_dates");

    // Active buildWorshipStations fallback parity for weekly+annual IDs 51 (8-15 eve) and 304 (10-1, 12-10, 12-18 daytime)
    assert(shaban15Bucketed.has(51), "15 Shaban eve bucketed mode must include ID 51 (Dua Kumayl)");
    assert(shaban15NoSched.has(51), "15 Shaban eve fallback (null schedule) must include ID 51 (Dua Kumayl)");

    const eidChecks = [
      { label: "Eid al-Fitr (10-1)", hijri: { year: 1448, month: 10, day: 1 }, now: new Date("2027-03-09T07:00:00Z") },
      { label: "Eid al-Adha (12-10)", hijri: { year: 1448, month: 12, day: 10 }, now: new Date("2027-05-16T07:00:00Z") },
      { label: "Eid al-Ghadir (12-18)", hijri: { year: 1448, month: 12, day: 18 }, now: new Date("2027-05-24T07:00:00Z") }
    ];
    for (const check of eidChecks) {
      state.hijri = check.hijri;
      state.hijriDayBuckets = buckets;
      state.calendarSchedule = schedule;
      worshipCache.key = "";
      const bucketedIds = collectMafatihIds(buildWorshipStations(check.now), worshipCache.anytimeDeeds);
      state.hijriDayBuckets = null;
      state.calendarSchedule = schedule;
      worshipCache.key = "";
      const schedIds = collectMafatihIds(buildWorshipStations(check.now), worshipCache.anytimeDeeds);
      state.hijriDayBuckets = null;
      state.calendarSchedule = null;
      worshipCache.key = "";
      const noSchedIds = collectMafatihIds(buildWorshipStations(check.now), worshipCache.anytimeDeeds);
      assert(bucketedIds.has(304), `${check.label} bucketed mode must include ID 304 (Dua al-Nudbah)`);
      assert(schedIds.has(304), `${check.label} schedule fallback must include ID 304 (Dua al-Nudbah)`);
      assert(noSchedIds.has(304), `${check.label} null-schedule fallback must include ID 304 (Dua al-Nudbah)`);
    }

    // Per-weekday prayers (IDs 704-710) surface in buckets.weekday["0"]-["6"] and on Home times view for each matching weekday
    const weekdayPrayerDates = [
      { id: 705, dow: 0, label: "Sunday", now: new Date("2026-07-19T07:00:00Z") },
      { id: 706, dow: 1, label: "Monday", now: new Date("2026-07-20T07:00:00Z") },
      { id: 707, dow: 2, label: "Tuesday", now: new Date("2026-07-21T07:00:00Z") },
      { id: 708, dow: 3, label: "Wednesday", now: new Date("2026-07-22T07:00:00Z") },
      { id: 709, dow: 4, label: "Thursday", now: new Date("2026-07-23T07:00:00Z") },
      { id: 710, dow: 5, label: "Friday", now: new Date("2026-07-24T07:00:00Z") },
      { id: 704, dow: 6, label: "Saturday", now: new Date("2026-07-25T07:00:00Z") }
    ];
    for (const wp of weekdayPrayerDates) {
      const dowBucket = Array.isArray(buckets.weekday?.[String(wp.dow)]?.daytime) ? buckets.weekday[String(wp.dow)].daytime : [];
      assert(dowBucket.includes(wp.id), `buckets.weekday["${wp.dow}"] (${wp.label}) must include weekday prayer ID ${wp.id}`);
      state.hijri = { year: 1448, month: 2, day: 5 + wp.dow };
      state.hijriDayBuckets = buckets;
      state.calendarSchedule = schedule;
      worshipCache.key = "";
      const dayIds = collectMafatihIds(buildWorshipStations(wp.now), worshipCache.anytimeDeeds);
      assert(dayIds.has(wp.id), `Home times view on ${wp.label} must include weekday prayer ID ${wp.id}`);
      assert(!dayIds.has(505), `Home times view on ${wp.label} must not duplicate combined anthology ID 505`);
      for (const other of weekdayPrayerDates) {
        if (other.id !== wp.id) {
          assert(!dayIds.has(other.id), `Home times view on ${wp.label} must not include ${other.label} prayer ID ${other.id}`);
        }
      }
    }

    // Cache key invalidation when state.calendarSchedule loads while state.hijriDayBuckets is null
    const cacheNow = new Date("2026-06-25T07:00:00Z");
    state.hijri = { year: 1448, month: 1, day: 10 };
    state.hijriDayBuckets = null;
    state.calendarSchedule = null;
    const keyWithoutSched = getWorshipCacheKey(cacheNow);
    state.calendarSchedule = schedule;
    const keyWithSched = getWorshipCacheKey(cacheNow);
    assert(
      keyWithoutSched !== keyWithSched,
      `getWorshipCacheKey must change when state.calendarSchedule loads (both returned ${keyWithoutSched})`
    );
    }
  );

  return {
    name: "occasion-fallback",
    ok: errors.length === 0,
    errors,
    summary: "buildWorshipStations fallback parity verified for annual day, annual eve, and monthly occasions (with and without calendarSchedule) plus cache-key invalidation"
  };
}

const EVE_OCCASION_KEYS = new Set(["8-15", "9-1", "9-19", "9-21", "9-23"]);
const MIXED_DAY_OCCASION_KEYS = new Set(["10-1", "12-9", "12-10", "12-18"]);
const UNTIMED_DAY_OCCASION_KEYS = new Set(["1-1", "1-10", "2-20", "3-17", "6-20", "7-13", "7-27", "11-25", "12-24"]);
const DUAL_PHASE_ALL_DAY_CASES = [
  { id: 56, hijri: { year: 1448, month: 9, day: 13 } },
  { id: 121, hijri: { year: 1448, month: 8, day: 5 } },
  { id: 130, hijri: { year: 1448, month: 9, day: 5 } },
  { id: 156, hijri: { year: 1448, month: 9, day: 14 } },
  { id: 191, hijri: { year: 1448, month: 12, day: 10 } },
  { id: 192, hijri: { year: 1448, month: 12, day: 18 } },
  { id: 195, hijri: { year: 1448, month: 1, day: 1 } },
  { id: 196, hijri: { year: 1448, month: 1, day: 10 } },
  { id: 207, hijri: { year: 1448, month: 5, day: 1 } },
  { id: 238, hijri: { year: 1448, month: 7, day: 27 } },
  { id: 257, hijri: { year: 1448, month: 7, day: 1 } },
  { id: 258, hijri: { year: 1448, month: 7, day: 15 } },
  { id: 259, hijri: { year: 1448, month: 8, day: 15 } },
  { id: 261, hijri: { year: 1448, month: 10, day: 1 } },
  { id: 262, hijri: { year: 1448, month: 12, day: 9 } },
  { id: 372, hijri: { year: 1448, month: 9, day: 29 } }
];

export function validateOccasionNotificationRouting(datasets) {
  const { errors, assert } = createAssert();

  const full = datasets?.full ?? readJson("data/mafatih_full.json");
  const buckets = datasets?.buckets ?? readJson("data/calendar_schedule.json").buckets;
  const schedule = datasets?.schedule ?? readJson("data/calendar_schedule.json").rules;
  const alertSyncJs = readText("assets/js/alert-sync.js");
  const swJs = readText("sw.js");
  const timesJs = readText("assets/js/pages/times.js");
  const timesInteractionsJs = readText("assets/js/pages/times-interactions.js");

  // 1. Verify MAJOR_HIJRI_OCCASION_MAP completeness (18 occasions: 5 eve + 13 day)
  assert(
    MAJOR_HIJRI_OCCASION_MAP.size === 18,
    `MAJOR_HIJRI_OCCASION_MAP must contain 18 major occasions, got ${MAJOR_HIJRI_OCCASION_MAP.size}`
  );
  for (const [key, occ] of MAJOR_HIJRI_OCCASION_MAP.entries()) {
    const url = buildHijriOccasionFocusUrl(key, occ.phase);
    const expectedUrl = `/?focus=occasion&occ=${encodeURIComponent(key)}&phase=${encodeURIComponent(occ.phase)}`;
    assert(
      url === expectedUrl,
      `buildHijriOccasionFocusUrl(${key}, ${occ.phase}) must return ${expectedUrl}, got ${url}`
    );
  }
  assert(
    buildHijriOccasionFocusUrl("", "") === "/?focus=daily-deeds",
    "buildHijriOccasionFocusUrl('', '') must preserve backward-compatible fallback '/?focus=daily-deeds'"
  );

  // 2. Verify alert-sync.js, sw.js, and times.js wiring
  assert(
    alertSyncJs.includes("occasionKey") &&
    alertSyncJs.includes("occasionPhase") &&
    alertSyncJs.includes("buildHijriOccasionFocusUrl("),
    "assets/js/alert-sync.js must attach occasionKey, occasionPhase, and phase-aware focus URL to Hijri occasion alerts"
  );
  assert(
    swJs.includes("notifData.occasionKey = st.occasionKey") &&
    swJs.includes("notifData.occasionPhase = st.occasionPhase") &&
    swJs.includes("type: 'FOCUS_OCCASION'") &&
    swJs.includes("type: 'FOCUS_DAILY_DEEDS'"),
    "sw.js must forward occasionKey/occasionPhase and post FOCUS_OCCASION while keeping FOCUS_DAILY_DEEDS fallback"
  );
  assert(
    timesJs.includes('focusVal === "occasion"') &&
    timesJs.includes('params.delete("occ")') &&
    timesJs.includes('params.delete("phase")') &&
    timesJs.includes('e?.data?.type === "FOCUS_OCCASION"') &&
    timesJs.includes('e?.data?.type === "FOCUS_DAILY_DEEDS"') &&
    timesInteractionsJs.includes("findOccasionTimedStationWrap(") &&
    timesInteractionsJs.includes("openAndScrollStationDrawer("),
    "assets/js/pages/times.js and times-interactions.js must consume FOCUS_OCCASION / ?focus=occasion&occ&phase, clean URL params, and route to timed stations or untimed shelf"
  );

  // 3. Verify buildSwSchedulePayload preserves occasionKey, occasionPhase, and URL
  const sampleFire = new Date("2026-07-01T04:00:00Z");
  const sampleNow = new Date("2026-07-01T03:00:00Z");
  let payloadChecked = false;
  withWorshipEnv(
    {
      calcSettings: { ...PrayerTiming.DEFAULT_TIMING_SETTINGS },
      data: full,
      dailyItems: [],
      hijriDayBuckets: buckets,
      calendarSchedule: schedule,
      stateOverrides: {
        previewDate: null
      },
      stateKeys: ["hijri"]
    },
    () => {
      const payload = buildSwSchedulePayload(sampleNow, [], [
        {
          id: "hijri_occ_9_23",
          isHijriOccasion: true,
          occasionKey: "9-23",
          occasionPhase: "eve",
          name: "ليلة القدر الثالثة",
          title: "مفاتيح الجنان — تذكير بمناسبة هجرية",
          body: "ليلة القدر الثالثة",
          url: buildHijriOccasionFocusUrl("9-23", "eve"),
          time: sampleFire
        }
      ]);
      const st = payload?.stations?.find(x => x.id === "hijri_occ_9_23");
      assert(
        Boolean(st) &&
        st.occasionKey === "9-23" &&
        st.occasionPhase === "eve" &&
        st.url === "/?focus=occasion&occ=9-23&phase=eve",
        "buildSwSchedulePayload must serialize occasionKey, occasionPhase, and phase-aware URL"
      );
      payloadChecked = true;

      // 4. Simulate all 18 major occasions through buildWorshipStations
      let routedCount = 0;
      for (const [key, occ] of MAJOR_HIJRI_OCCASION_MAP.entries()) {
        const isEve = occ.phase === "eve";
        // For eve occasions: evaluate at 19:30+03:00 (16:30 UTC, after Maghrib in Baghdad)
        // For day occasions: evaluate at 10:00+03:00 (07:00 UTC, daytime after Sunrise)
        const now = isEve
          ? new Date("2026-07-01T16:30:00Z")
          : new Date("2026-07-01T07:00:00Z");

        state.hijri = { year: 1448, month: occ.month, day: occ.day };
        worshipCache.key = "";
        buildWorshipStations(now);

        const grouped = worshipCache.groupedMafatih || new Map();
        const standaloneTimed = Array.isArray(worshipCache.standaloneTimedDeeds) ? worshipCache.standaloneTimedDeeds : [];
        const anytime = Array.isArray(worshipCache.anytimeDeeds) ? worshipCache.anytimeDeeds : [];

        // Collect timed occasion deeds per station (grouped + standalone timed cards) and verify zero duplication in anytimeDeeds
        const timedIds = new Set();
        const timedOccasionStations = [];
        for (const [stationId, list] of grouped.entries()) {
          if (!Array.isArray(list)) continue;
          let hasOcc = false;
          for (const d of list) {
            const rawId = d?.rawItem?.id != null ? Number(d.rawItem.id) : null;
            if (rawId != null) timedIds.add(rawId);
            if (d && d.isOccasion === true) hasOcc = true;
          }
          if (hasOcc) timedOccasionStations.push(stationId);
        }
        let hasStandaloneOcc = false;
        for (const d of standaloneTimed) {
          const rawId = d?.rawItem?.id != null ? Number(d.rawItem.id) : null;
          if (rawId != null) timedIds.add(rawId);
          if (d && d.isOccasion === true) hasStandaloneOcc = true;
        }
        if (hasStandaloneOcc) timedOccasionStations.push("standalone_timed");

        const untimedOccasionDeeds = [];
        for (const d of anytime) {
          const rawId = d?.rawItem?.id != null ? Number(d.rawItem.id) : null;
          assert(
            rawId == null || !timedIds.has(rawId),
            `Occasion ${key}: timed deed #${rawId} must not be duplicated in anytimeDeeds (#dailyUntimedWrap)`
          );
          if (d && d.isOccasion === true) untimedOccasionDeeds.push(d);
        }

        if (EVE_OCCASION_KEYS.has(key)) {
          const hasEveTimed = timedOccasionStations.includes("eve_deeds") || timedOccasionStations.includes("sahar");
          assert(
            hasEveTimed,
            `Eve occasion ${key} (${occ.name}) must route to eve_deeds or sahar timed station (found: [${timedOccasionStations.join(", ")}])`
          );
          routedCount++;
        } else if (key === "1-1") {
          const hasDeed195Untimed = untimedOccasionDeeds.some(
            d => Number(d?.rawItem?.id) === 195 && d.isOccasion === true
          );
          assert(
            timedOccasionStations.length === 0 && hasDeed195Untimed,
            `1 Muharram (1-1) must route deed #195 to #dailyUntimedWrap with zero timed occasion stations (stations: [${timedOccasionStations.join(", ")}])`
          );
          routedCount++;
        } else if (MIXED_DAY_OCCASION_KEYS.has(key)) {
          assert(
            timedOccasionStations.length > 0,
            `Mixed daytime occasion ${key} (${occ.name}) must surface primary timed occasion deeds in a timed station`
          );
          routedCount++;
        } else if (UNTIMED_DAY_OCCASION_KEYS.has(key)) {
          const hasLeakedDaytimeCard =
            timedOccasionStations.includes("morning_deeds") ||
            timedOccasionStations.includes("standalone_timed") ||
            timedOccasionStations.includes("shuruq");
          assert(
            untimedOccasionDeeds.length > 0 && !hasLeakedDaytimeCard,
            `Untimed daytime occasion ${key} (${occ.name}) must surface occasion deeds in #dailyUntimedWrap without leaking into morning_deeds/standalone_timed/shuruq (stations: [${timedOccasionStations.join(", ")}])`
          );
          routedCount++;
        } else {
          assert(
            timedOccasionStations.length > 0 || untimedOccasionDeeds.length > 0,
            `Occasion ${key} (${occ.name}) must resolve to at least one visible Home container`
          );
          routedCount++;
        }
      }

      assert(routedCount === 18, `Expected 18 verified occasions, got ${routedCount}`);

      // 5. Verify all 16 dual-phase all-day occasions route to anytimeDeeds during daytime (0 leaks into morning_deeds/standalone_timed/shuruq) and eve_deeds/sahar at night
      const prevShowShuruq = state.showShuruq;
      const dayNow = new Date("2026-07-01T07:00:00Z"); // 10:00 Baghdad (Wednesday daytime)
      const eveNow = new Date("2026-07-01T16:30:00Z"); // 19:30 Baghdad (after Maghrib)
      for (const tc of DUAL_PHASE_ALL_DAY_CASES) {
        state.hijri = { ...tc.hijri };
        for (const showShuruq of [false, true]) {
          state.showShuruq = showShuruq;
          worshipCache.key = "";
          buildWorshipStations(dayNow);
          const grouped = worshipCache.groupedMafatih || new Map();
          const standaloneTimed = Array.isArray(worshipCache.standaloneTimedDeeds) ? worshipCache.standaloneTimedDeeds : [];
          const anytime = Array.isArray(worshipCache.anytimeDeeds) ? worshipCache.anytimeDeeds : [];
          const inAnytime = anytime.some(d => Number(d?.rawItem?.id) === tc.id);
          const leakedTimedStations = [];
          for (const [stationId, list] of grouped.entries()) {
            if (Array.isArray(list) && list.some(d => Number(d?.rawItem?.id) === tc.id)) {
              leakedTimedStations.push(stationId);
            }
          }
          if (standaloneTimed.some(d => Number(d?.rawItem?.id) === tc.id)) {
            leakedTimedStations.push("standalone_timed");
          }
          assert(
            inAnytime && leakedTimedStations.length === 0,
            `Dual-phase occasion #${tc.id} (${tc.hijri.month}-${tc.hijri.day}, showShuruq=${showShuruq}) daytime: expected anytimeDeeds only, got inAnytime=${inAnytime} timed=[${leakedTimedStations.join(", ")}]`
          );
        }

        state.hijri = addHijriDays(tc.hijri, -1);
        state.showShuruq = false;
        worshipCache.key = "";
        buildWorshipStations(eveNow);
        const eveGrouped = worshipCache.groupedMafatih || new Map();
        const eveAnytime = Array.isArray(worshipCache.anytimeDeeds) ? worshipCache.anytimeDeeds : [];
        const inEveTimed =
          (eveGrouped.get("eve_deeds") || []).some(d => Number(d?.rawItem?.id) === tc.id) ||
          (eveGrouped.get("sahar") || []).some(d => Number(d?.rawItem?.id) === tc.id);
        const inEveAnytime = eveAnytime.some(d => Number(d?.rawItem?.id) === tc.id);
        assert(
          inEveTimed && !inEveAnytime,
          `Dual-phase occasion #${tc.id} (${tc.hijri.month}-${tc.hijri.day}) eve: expected eve_deeds/sahar timed station only, got inEveTimed=${inEveTimed} inEveAnytime=${inEveAnytime}`
        );
      }
      state.showShuruq = prevShowShuruq;
    }
  );

  assert(payloadChecked, "SW schedule payload serialization check must execute");

  return {
    name: "occasion-notification-routing",
    ok: errors.length === 0,
    summary: `All 18 major Hijri occasions (5 eve + 4 mixed timed + 9 untimed daytime) and 16 dual-phase daytime/eve occasions verified with zero duplication in #dailyUntimedWrap`,
    errors
  };
}

const TAQIB_IDS = [131, 132, 133, 134, 416, 418, 419, 420, 421, 423, 424, 429, 430, 431, 432, 433, 434, 574, 575];
const OFF_TIMES_PAGE_IDS = [405, 406, 407, 480, 505];

export async function validateFastingTaxonomy(datasets) {
  const { errors, assert } = createAssert();
  const full = datasets?.full ?? readJson("data/mafatih_full.json");
  const buckets = datasets?.buckets ?? readJson("data/calendar_schedule.json").buckets;
  const schedule = datasets?.schedule ?? readJson("data/calendar_schedule.json").rules;
  const byId = new Map(full.map(it => [it.id, it]));

  // 1. التصنيفات (تقسيم عام): كل عمل في تصنيف معروف، وكل تصنيف غير فارغ، و«تعلم» و«التعقيبات والأذكار» مضبوطان
  const shelfCounts = new Map();
  for (const it of full) {
    const shelf = getCanonicalShelf(it);
    assert(CANONICAL_SHELF_ORDER.includes(shelf), `ID ${it.id}: shelf "${shelf}" missing from CANONICAL_SHELF_ORDER`);
    shelfCounts.set(shelf, (shelfCounts.get(shelf) || 0) + 1);
  }
  for (const shelf of CANONICAL_SHELF_ORDER) {
    assert(shelfCounts.has(shelf), `Category "${shelf}" must contain at least one deed`);
  }
  assert(CANONICAL_SHELF_ORDER.includes("تعلم"), "A «تعلم» category must exist");
  for (const id of [405, 406, 407]) {
    assert(getCanonicalShelf(byId.get(id)) === "تعلم", `ID ${id} must be in the «تعلم» category`);
  }
  for (const id of TAQIB_IDS) {
    assert(byId.get(id)?.type === "تعقيبات", `ID ${id} must be typed «تعقيبات»`);
    assert(getCanonicalShelf(byId.get(id)) === "التعقيبات والأذكار", `ID ${id} must be in the «التعقيبات والأذكار» category`);
  }

  // أعمال لها يوم معلوم بلا وقت محدد فيه تُعرض في «أعمال اليوم» لا في «الأعمال القادمة»
  for (const id of [209, 179]) {
    assert(byId.get(id)?.schedule_mode === "anytime", `ID ${id} (known day, any time) must be schedule_mode 'anytime'`);
  }

  // 3. تصنيف الصيام والأحكام الشرعية الموحّدة
  const ruling = WorshipSchedule.getFastingDayRuling;
  assert(typeof ruling === "function", "WorshipSchedule.getFastingDayRuling must be exported");
  assert(ruling({ month: 10, day: 1 }) === "prohibited" && ruling("1447-10-01") === "prohibited", "1 Shawwal (Eid al-Fitr) must have ruling 'prohibited'");
  assert(ruling({ month: 12, day: 10 }) === "prohibited" && ruling("1447-12-10") === "prohibited", "10 Dhu al-Hijja (Eid al-Adha) must have ruling 'prohibited'");
  assert(ruling({ month: 1, day: 10 }) === "discouraged" && ruling("1448-01-10") === "discouraged", "10 Muharram (Ashura) must have ruling 'discouraged'");
  assert(ruling({ month: 9, day: 15 }) === "obligatory" && ruling("1447-09-15") === "obligatory", "Ramadan days must have ruling 'obligatory'");
  assert(ruling({ month: 4, day: 6 }) === "allowed" && ruling("1447-04-06") === "allowed", "Ordinary Hijri dates must have ruling 'allowed'");

  const fast = WorshipSchedule.getFastingDayInfo;
  assert(fast({ month: 9, day: 15, dow: 2 })?.type === "obligatory", "Ramadan days must be obligatory fasting");
  assert(fast({ month: 10, day: 1, dow: 1 }) === null, "1 Shawwal (Eid al-Fitr) must not be a fasting day");
  assert(fast({ month: 12, day: 10, dow: 1 }) === null, "10 Dhu al-Hijja (Eid al-Adha) must not be a fasting day");
  assert(fast({ month: 1, day: 10, dow: 4 }) === null, "Ashura must not be marked as a fasting day");
  assert(fast({ month: 4, day: 6, dow: 1 })?.type === "recommended" && fast({ month: 4, day: 6, dow: 1 }).isWeekly, "Mondays must be recommended (weekly) fasting");
  assert(fast({ month: 4, day: 6, dow: 4 })?.type === "recommended", "Thursdays must be recommended fasting");
  assert(fast({ month: 4, day: 6, dow: 2 }) === null, "An ordinary Tuesday must not be a fasting day");
  assert(fast({ month: 7, day: 13, dow: 2 })?.reasons?.includes("الأيام البيض"), "13 of the month must be an Ayyam al-Bid recommended day");

  // 3b. حراسة سجل الصيام وواجهة المتابعة لأيام العيدين وعاشوراء
  {
    const storage = createMockStorage();
    const toasts = [];
    const { byId: trackerEls, doc: trackerDoc } = createMockDocument({
      elements: [
        ["trackerChecklistCard", "section"],
        ["trackerChecklistTitleText", "span"],
        ["trackerSelectedDateLabel", "span"],
        ["trackerPastDayBadge", "span", { hidden: true }],
        ["trackerPrevDayBtn", "button"],
        ["trackerNextDayBtn", "button"],
        ["trackerReturnTodayBtn", "button", { hidden: true }],
        ["trackerExcusedBanner", "div", { hidden: true }],
        ["trackerExcusedGuidance", "div", { hidden: true }],
        ["trackerObligatoryGrid", "div"],
        ["trackerTodayObligatoryBadge", "span"],
        ["trackerFastingBox", "button"],
        ["trackerFastingCountVal", "span"],
        ["trackerFastingRow", "div"],
        ["trackerFastingTitle", "strong"],
        ["trackerFastingSub", "span"],
        ["trackerFastingActions", "div"],
        ["trackerFastingToggleBtn", "button"],
        ["trackerFastingMissedBtn", "button", { hidden: true }],
        ["trackerFastingQadaBtn", "button", { hidden: true }]
      ]
    });
    withMockEnv(
      {
        globals: {
          localStorage: storage,
          document: trackerDoc,
          setTimeout: () => 1,
          clearTimeout: () => {}
        },
        state: {
          worshipHistory: {},
          trackerSelectedDateKey: null,
          hijriOffset: 0
        },
        stateKeys: ["hijri", "coords", "location", "cityTimeZone", "calcSettings"],
        coreHooks: {
          toast: msg => toasts.push(String(msg || "")),
          announceStatus: () => {}
        }
      },
      () => {
        const refNow = new Date("2026-07-01T09:00:00Z");

        // Blocked Eid writes in setWorshipDayFastingStatus + allowed clear of legacy Eid entries
        assert(setWorshipDayFastingStatus("1447-10-01", "fasted", refNow) === "", "setWorshipDayFastingStatus must reject 'fasted' on 1 Shawwal (Eid al-Fitr)");
        assert(getWorshipDayFastingStatus(state.worshipHistory, "1447-10-01") === "", "1 Shawwal must not be persisted as fasted");
        assert(setWorshipDayFastingStatus("1447-12-10", "fasted", refNow) === "", "setWorshipDayFastingStatus must reject 'fasted' on 10 Dhu al-Hijja (Eid al-Adha)");
        assert(getWorshipDayFastingStatus(state.worshipHistory, "1447-12-10") === "", "10 Dhu al-Hijja must not be persisted as fasted");

        // Pre-existing legacy Eid entries can still be cleared via empty status
        state.worshipHistory["1447-10-01"] = { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" };
        assert(setWorshipDayFastingStatus("1447-10-01", "", refNow) === "", "Clearing legacy Eid fasting status must succeed");
        assert(getWorshipDayFastingStatus(state.worshipHistory, "1447-10-01") === "", "Legacy Eid fasting entry must be cleared");

        // Valid obligatory and voluntary fasting writes still succeed
        assert(setWorshipDayFastingStatus("1447-09-15", "fasted", refNow) === "fasted", "Ramadan fasting write must succeed");
        assert(setWorshipDayFastingStatus("1447-07-13", "fasted", refNow) === "fasted", "Voluntary fasting write must succeed");

        // countFastedDays skips prohibited Eid keys while counting valid obligatory & voluntary fasts
        const mixedHistory = {
          "1447-09-15": { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" },
          "1447-07-13": { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" },
          "1447-10-01": { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" },
          "1447-12-10": { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" },
          "1448-01-10": { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" }
        };
        assert(countFastedDays(mixedHistory) === 3, `countFastedDays must skip prohibited Eid dates and count valid days (expected 3, got ${countFastedDays(mixedHistory)})`);

        // Tracker UI on Eid al-Fitr (1447-10-01) and Eid al-Adha (1447-12-10), even with legacy 'fasted' in storage
        state.worshipHistory = {
          "1447-09-15": { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" },
          "1447-07-13": { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" },
          "1447-10-01": { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" },
          "1447-12-10": { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" }
        };
        for (const [eidKey, eidHijri, eidNow, label] of [
          ["1447-10-01", { year: 1447, month: 10, day: 1 }, new Date("2026-03-21T09:00:00Z"), "1 Shawwal (Eid al-Fitr)"],
          ["1447-12-10", { year: 1447, month: 12, day: 10 }, new Date("2026-05-28T09:00:00Z"), "10 Dhu al-Hijja (Eid al-Adha)"]
        ]) {
          state.hijri = eidHijri;
          state.trackerSelectedDateKey = eidKey;
          renderTrackerChecklist(eidNow);
          assert(trackerEls.get("trackerFastingSub").textContent === "يوم عيد — يحرم صيامه شرعاً", `${label}: #trackerFastingSub must show prohibited Eid copy`);
          assert(trackerEls.get("trackerFastingToggleBtn").hidden === true, `${label}: #trackerFastingToggleBtn must be hidden`);
          assert(trackerEls.get("trackerFastingMissedBtn").hidden === true, `${label}: #trackerFastingMissedBtn must be hidden`);
          assert(trackerEls.get("trackerFastingQadaBtn").hidden === true, `${label}: #trackerFastingQadaBtn must be hidden`);
          assert(trackerEls.get("trackerFastingActions").hidden === true, `${label}: #trackerFastingActions must be hidden`);
          assert(trackerEls.get("trackerFastingBox").onclick === null, `${label}: #trackerFastingBox.onclick must be disabled (null)`);
          assert(!trackerEls.get("trackerFastingBox").classList.contains("is-fasted"), `${label}: #trackerFastingBox must not be marked is-fasted even with legacy entry`);
          assert(trackerEls.get("trackerFastingBox").getAttribute("aria-pressed") === "false", `${label}: #trackerFastingBox aria-pressed must be 'false'`);
          assert(trackerEls.get("trackerFastingCountVal").textContent === "2", `${label}: #trackerFastingCountVal must show filtered valid count (2)`);
        }

        // Tracker UI on Ashura (1448-01-10): non-recommended copy and no recommended fasting toast
        state.hijri = { year: 1448, month: 1, day: 10 };
        state.trackerSelectedDateKey = "1448-01-10";
        toasts.length = 0;
        renderTrackerChecklist(refNow);
        const ashuraSub = trackerEls.get("trackerFastingSub").textContent;
        assert(
          ashuraSub.includes("غير مستحب") && !ashuraSub.includes("صيام مستحب"),
          `Ashura #trackerFastingSub must show non-recommended notice (got "${ashuraSub}")`
        );
        assert(trackerEls.get("trackerFastingToggleBtn").hidden === false, "Ashura #trackerFastingToggleBtn must remain available");
        assert(typeof trackerEls.get("trackerFastingBox").onclick === "function", "Ashura #trackerFastingBox.onclick must remain active");
        trackerEls.get("trackerFastingToggleBtn").onclick();
        assert(
          toasts.length > 0 && !toasts.some(t => t.includes("مستحب")),
          `Ashura fasting toggle toast must avoid recommended fasting copy (got ${JSON.stringify(toasts)})`
        );
        assert(
          !trackerEls.get("trackerFastingSub").textContent.includes("مستحب"),
          `Ashura fasted #trackerFastingSub must avoid recommended copy (got "${trackerEls.get("trackerFastingSub").textContent}")`
        );
      }
    );
  }

  // 4. الفلاتر
  const defKeys = TIMER_FILTER_DEFS.map(d => d.key);
  assert(defKeys.includes("fastObligatory") && defKeys.includes("fastRecommended"), "TIMER_FILTER_DEFS must expose the two fasting filters");
  assert(defKeys[0] === "obligatory" && defKeys[1] === "fastObligatory", "TIMER_FILTER_DEFS must place fastObligatory directly beside obligatory");
  const normDefault = normalizeTimerFilters(undefined);
  assert(normDefault.fastObligatory === true && normDefault.fastRecommended === false, "Default fasting filters: obligatory ON, recommended OFF");
  assert(WorshipSchedule.isTimerFilterLocked(normDefault, "fastObligatory") === true, "fastObligatory must be locked in the filter menu");
  const toggledOblig = WorshipSchedule.toggleTimerFilterState(normDefault, "fastObligatory");
  assert(toggledOblig.fastObligatory === true, "toggleTimerFilterState must keep fastObligatory locked ON");
  const toggled = WorshipSchedule.toggleTimerFilterState(normDefault, "fastRecommended");
  assert(toggled.fastRecommended === true, "toggleTimerFilterState must flip fastRecommended");

  // 4b. المسبحة: «رب اغفر لي 75» منفصلة وبسيطة، وكل ما ليس تسبيحاً أو مركّباً له إشعار تعليمي ورابط لصفحة العمل
  for (const gone of ["rabb_ighfir", "safar_dua10", "nisan70"]) {
    assert(!Object.hasOwn(TASBIH_PRESETS, gone), `Tasbih preset "${gone}" must be removed (complex or not a tasbih)`);
  }
  const rabb = TASBIH_PRESETS.rabb_ighfir75;
  assert(Boolean(rabb) && rabb.name === "رب اغفر لي 75" && rabb.stages.length === 1 && rabb.stages[0].target === 75, "rabb_ighfir75 must be a single-stage 75 counter");
  assert(byId.get(703)?.type === "تسبيحات وتهليلات واستغفار" && byId.get(703)?.execution_window?.recurrence === "anytime", "Deed 703 (general istighfar page) must exist as an anytime dhikr");
  assert(DEED_TASBIH_PRESETS[703]?.includes("rabb_ighfir75") && DEED_TASBIH_PRESETS[504]?.includes("rabb_ighfir75"), "Deeds 703 and 504 must link to rabb_ighfir75");
  const groupKeys = new Set(TASBIH_GROUP_DEFS.map(g => g.key));
  const orderSet = new Set(TASBIH_PRESET_ORDER);
  assert(orderSet.size === TASBIH_PRESET_ORDER.length, "TASBIH_PRESET_ORDER must not repeat presets");
  for (const pid of Object.keys(TASBIH_PRESETS)) {
    if (pid === "custom") continue;
    assert(orderSet.has(pid), `Preset ${pid} missing from TASBIH_PRESET_ORDER`);
    assert(groupKeys.has(TASBIH_PRESET_GROUPS[pid]), `Preset ${pid} must belong to a defined group`);
    if (TASBIH_PRESET_GROUPS[pid] !== "dhikr") {
      const guide = getTasbihPresetGuide(pid);
      assert(Boolean(guide) && typeof guide.note === "string" && guide.note.length >= 20, `Preset ${pid} (non-dhikr) needs an educational note`);
      assert(Boolean(guide) && byId.has(guide.deedId) && (DEED_TASBIH_PRESETS[guide.deedId] || []).includes(pid), `Preset ${pid}: guide deed ${guide?.deedId} must exist and link back to the preset`);
    }
  }
  for (const [pid, guide] of Object.entries(TASBIH_PRESET_GUIDE)) {
    const deed = byId.get(guide.deedId);
    assert(Boolean(deed), `TASBIH_PRESET_GUIDE.${pid}: deedId ${guide.deedId} must exist in catalog`);
    if (deed) {
      assert(deed.canonical_id == null, `TASBIH_PRESET_GUIDE.${pid}: deedId ${guide.deedId} must be canonical (canonical_id == null, got ${deed.canonical_id})`);
      assert(deed.schedule_mode !== "excluded", `TASBIH_PRESET_GUIDE.${pid}: deedId ${guide.deedId} must not have schedule_mode="excluded"`);
    }
  }
  assert(TASBIH_PRESET_GUIDE.jafar_tasbihat?.deedId === 35, `TASBIH_PRESET_GUIDE.jafar_tasbihat.deedId must be 35 (got ${TASBIH_PRESET_GUIDE.jafar_tasbihat?.deedId})`);

  // Regression: aml.js canonical_id resolution (#20 -> #35, missing target fallback, cycle guard)
  const amlJs = readText("assets/js/pages/aml.js");
  assert(
    amlJs.includes("async function resolveCanonicalDeed(") &&
    amlJs.includes("syncDeedUrlId(") &&
    amlJs.includes("visited.has(canonicalId)"),
    "assets/js/pages/aml.js must define resolveCanonicalDeed with visited-ID cycle guard and syncDeedUrlId URL normalization"
  );
  const fnMatch = amlJs.match(/async function resolveCanonicalDeed\([\s\S]*?\n\}/);
  assert(Boolean(fnMatch), "Could not locate resolveCanonicalDeed in assets/js/pages/aml.js");
  if (fnMatch) {
    const resolveCanonicalDeed = runInVmSandbox(`(${fnMatch[0]})`, { fetchCombinedDeedRecord: async () => null }, "assets/js/pages/aml.js#resolveCanonicalDeed").result;
    const deed20 = readJson("data/details/chunk_0.json")["20"];
    const deed35 = readJson("data/details/chunk_0.json")["35"];
    const realMap = new Map([[20, deed20], [35, deed35]]);
    const resolvedReal = await resolveCanonicalDeed(deed20, async id => realMap.get(id) ?? null);
    assert(resolvedReal?.id === 35 && resolvedReal?.canonical_id == null, `resolveCanonicalDeed must resolve deed #20 to canonical deed #35 (got #${resolvedReal?.id})`);

    const missingStart = { id: 901, canonical_id: 999999 };
    const resolvedMissing = await resolveCanonicalDeed(missingStart, async () => null);
    assert(resolvedMissing?.id === 901, `resolveCanonicalDeed must fall back to last valid bundle on missing target (got #${resolvedMissing?.id})`);

    let cycleFetches = 0;
    const cycleMap = new Map([
      [902, { id: 902, canonical_id: 903 }],
      [903, { id: 903, canonical_id: 902 }]
    ]);
    const resolvedCycle = await resolveCanonicalDeed(cycleMap.get(902), async id => {
      cycleFetches += 1;
      return cycleMap.get(id) ?? null;
    });
    assert(resolvedCycle?.id === 903 && cycleFetches === 1, `resolveCanonicalDeed must break cycles cleanly after 1 fetch (got id=${resolvedCycle?.id}, fetches=${cycleFetches})`);
  }

  for (const gid of Object.keys(TASBIH_PRESET_GROUPS)) assert(Object.hasOwn(TASBIH_PRESETS, gid), `Group map references unknown preset ${gid}`);
  const ctx = (month, day, dow, phase) => ({ hijriDate: { year: 1448, month, day }, shiftedGreg: new Date(Date.UTC(2027, 4, 15)), islamicDow: dow, solarPhase: phase });
  assert(getContextualTasbihPresetIds(buckets, ctx(12, 9, 5, "night"), 30).includes("arafah_eve_tasbihat1000"), "Night of Arafa must surface the Arafa-eve tasbih");
  const arafaDay = getContextualTasbihPresetIds(buckets, ctx(12, 9, 5, "day"), 30);
  assert(arafaDay.includes("arafah_tasbihat") && arafaDay.includes("dhulhijjah_tahlil10") && !arafaDay.includes("arafah_eve_tasbihat1000"), "Day of Arafa must surface the Arafa-day tasbih only");
  assert(getContextualTasbihPresetIds(buckets, ctx(9, 10, 2, "day"), 30).includes("ramadan_tasbihat10"), "Ramadan days must surface the daily Ramadan tasbihat");
  assert(getContextualTasbihPresetIds(buckets, ctx(9, 10, 2, "night"), 30).includes("ramadan_sahar"), "Ramadan nights must surface the sahar tasbihat");
  assert(getContextualTasbihPresetIds(buckets, ctx(9, 23, 2, "night"), 30).includes("qadr1000"), "The 23rd night of Ramadan must surface the Qadr counter");
  assert(getContextualTasbihPresetIds(buckets, ctx(4, 10, 2, "day"), 30).length === 0, "An ordinary day must not surface any contextual tasbih");

  const settings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
  withWorshipEnv(
    {
      calcSettings: settings,
      data: full,
      dataById: byId,
      dailyItems: full.filter(it => it.execution_window?.recurrence === "daily"),
      hijriDayBuckets: buckets,
      calendarSchedule: schedule,
      stateOverrides: {
        previewDate: null,
        showAsrFadila: false,
        showIshaOpt: false
      },
      stateKeys: ["hijri"]
    },
    () => {
      const idsOf = list => new Set(list.map(s => s.id));

      // 5. يوم صيام واجب (رمضان): محطتا الإمساك والإفطار بوقتيهما الصحيحين، وتتحكم بهما الفلاتر
      const ramadanNow = new Date("2027-02-15T09:00:00Z");
      state.hijri = { year: 1448, month: 9, day: 8 };
      worshipCache.key = "";
      const ramadanStations = buildWorshipStations(ramadanNow);
      const imsak = ramadanStations.find(s => s.id === "imsak");
      const iftar = ramadanStations.find(s => s.id === "iftar");
      assert(Boolean(imsak && iftar), "A Ramadan day must expose both imsak and iftar stations");
      if (imsak && iftar) {
        const pt = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, ramadanNow, settings, { timeZone: BAGHDAD_TZ }).pt;
        assert(imsak.fastingType === "obligatory" && iftar.fastingType === "obligatory", "Ramadan stations must be obligatory fasting");
        assert(imsak.time.getTime() === pt.fajr.getTime() - 10 * 60000 && imsak.endTime.getTime() === pt.fajr.getTime(), "Imsak must run from Fajr-10min to Fajr");
        assert(iftar.time.getTime() === pt.maghrib.getTime(), "Iftar must start at Maghrib");
      }
      // بين الغروب والمغرب: اليوم الهجري الجديد بدأ لكن صيام اليوم المنصرم لم ينتهِ، فيبقى إفطاره (لا إفطار الغد) حتى يمرّ المغرب
      {
        const ptR = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, ramadanNow, settings, { timeZone: BAGHDAD_TZ }).pt;
        const betweenNow = new Date(ptR.sunset.getTime() + 60000);
        assert(betweenNow.getTime() < ptR.maghrib.getTime(), "Test premise: Ja'fari Maghrib follows sunset");
        state.hijri = { year: 1448, month: 9, day: 9 };
        worshipCache.key = "";
        const between = buildWorshipStations(betweenNow);
        const iftarBetween = between.find(s => s.id === "iftar");
        assert(Boolean(iftarBetween) && Math.abs(iftarBetween.time.getTime() - ptR.maghrib.getTime()) < 1000, "Between sunset and Maghrib the pending iftar of the finishing day must stay on the page");
        assert(!between.some(s => s.id === "imsak"), "Between sunset and Maghrib tomorrow's imsak must not replace the pending iftar yet");
        const afterNow = new Date(ptR.maghrib.getTime() + 30 * 60000);
        worshipCache.key = "";
        const afterStations = buildWorshipStations(afterNow);
        const imsakAfter = afterStations.find(s => s.id === "imsak");
        const iftarAfter = afterStations.find(s => s.id === "iftar");
        assert(Boolean(imsakAfter && iftarAfter) && imsakAfter.time.getTime() > afterNow.getTime() && iftarAfter.time.getTime() > afterNow.getTime(), "After Maghrib the page must show tomorrow's imsak and iftar");
        state.hijri = { year: 1448, month: 9, day: 8 };
        worshipCache.key = "";
      }
      const visibleDefault = idsOf(WorshipSchedule.filterWorshipSchedule(ramadanStations, null, [], normalizeTimerFilters(undefined)).coreStations);
      assert(visibleDefault.has("imsak") && visibleDefault.has("iftar"), "Default filters must show obligatory fasting stations");
      const visibleLocked = idsOf(WorshipSchedule.filterWorshipSchedule(ramadanStations, null, [], { ...normalizeTimerFilters(undefined), fastObligatory: false }).coreStations);
      assert(visibleLocked.has("imsak") && visibleLocked.has("iftar"), "fastObligatory is locked ON and must keep obligatory fasting stations visible");

      // 6. يوم صيام مستحب (الاثنين) يظهر عند تفعيل «الصيام المستحب» فقط، ويوم عادي بلا محطات صيام
      const mondayNow = new Date("2026-12-14T09:00:00Z");
      state.hijri = { year: 1448, month: 7, day: 3 };
      worshipCache.key = "";
      const mondayStations = buildWorshipStations(mondayNow);
      assert(mondayStations.some(s => s.id === "iftar" && s.fastingType === "recommended"), "A Monday must expose recommended fasting stations");
      const monDefault = idsOf(WorshipSchedule.filterWorshipSchedule(mondayStations, null, [], normalizeTimerFilters(undefined)).coreStations);
      assert(!monDefault.has("imsak") && !monDefault.has("iftar"), "Recommended fasting stays hidden under default filters");
      const monOn = idsOf(WorshipSchedule.filterWorshipSchedule(mondayStations, null, [], { ...normalizeTimerFilters(undefined), fastRecommended: true }).coreStations);
      assert(monOn.has("imsak") && monOn.has("iftar"), "fastRecommended=true must show recommended fasting stations");
      const tuesdayNow = new Date("2026-12-15T09:00:00Z");
      state.hijri = { year: 1448, month: 7, day: 4 };
      worshipCache.key = "";
      assert(!buildWorshipStations(tuesdayNow).some(s => s.id === "imsak" || s.id === "iftar"), "An ordinary day must not expose fasting stations");

      // 7. ساعات النهار الاثنتا عشرة بطاقات منفردة بوقت كل ساعة، ونافلة الصبح في محطة نافلة الفجر، وأعمال السحر والصباح مخفية عند خلوها
      const hoursNow = new Date("2026-12-16T02:50:00Z"); // 05:50 بغداد
      state.hijri = { year: 1448, month: 4, day: 10 };
      worshipCache.key = "";
      const dayStations = buildWorshipStations(hoursNow);
      const byDeed = new Map();
      for (const s of dayStations) if (s.rawItem) byDeed.set(s.rawItem.id, s);
      let prevStart = 0;
      for (let id = 449; id <= 460; id++) {
        const e = byDeed.get(id);
        assert(Boolean(e) && e.parentStationId === "standalone_timed" && e.isStandaloneTimed === true, `Day-hour deed ${id} must be a standalone_timed card (got ${JSON.stringify(e?.parentStationId)})`);
        if (e?.time) {
          assert(e.time.getTime() > prevStart, `Day-hour deed ${id} must start after the previous hour`);
          prevStart = e.time.getTime();
        }
      }
      const filteredOrd = WorshipSchedule.filterWorshipSchedule(
        worshipCache.coreStations,
        worshipCache.groupedMafatih,
        worshipCache.anytimeDeeds,
        WorshipSchedule.DEFAULT_TIMER_FILTERS
      );
      assert(!filteredOrd.coreStations.some(s => s.id === "sahar"), "Non-Ramadan ordinary day must hide empty sahar station");
      assert(!(worshipCache.coreStations || []).some(s => s.id === "morning_deeds"), "Unused morning_deeds station must be removed from coreStations");
      assert(!filteredOrd.coreStations.some(s => s.id === "morning_deeds"), "Unused morning_deeds station must not appear in filtered coreStations");
      assert(!Object.hasOwn(WorshipSchedule.CORE_STATION_ORDER, "morning_deeds"), "CORE_STATION_ORDER must not contain morning_deeds");
      assert(!Object.hasOwn(CORE_STATION_GUIDES, "morning_deeds"), "CORE_STATION_GUIDES must not contain morning_deeds");
      const alertSyncSrc = readText("assets/js/alert-sync.js");
      assert(!alertSyncSrc.includes("\"morning_deeds\""), "alert-sync.js must not reference morning_deeds");

      // 7b. الأعمال الشهرية (#207، #209) تحمل isMonthly: true مع إبقاء isOccasion: true وتعرض شارة «شهري» قبل «مناسبة اليوم»
      const hijriDay1Now = new Date("2026-10-12T07:00:00Z"); // 10:00 بغداد
      state.hijri = { year: 1448, month: 5, day: 1 };
      worshipCache.key = "";
      const day1Stations = buildWorshipStations(hijriDay1Now);
      for (const monthlyId of [207, 209]) {
        const entry = day1Stations.find(s => s.rawItem && s.rawItem.id === monthlyId);
        assert(Boolean(entry) && entry.untimed === true, `Hijri day 1 monthly deed #${monthlyId} must appear as an untimed entry`);
        assert(entry?.isMonthly === true, `Hijri day 1 monthly deed #${monthlyId} must emit isMonthly: true`);
        assert(entry?.isOccasion === true, `Hijri day 1 monthly deed #${monthlyId} must preserve isOccasion: true`);
      }
      const timesPageSrc = readText("assets/js/pages/times.js");
      assert(
        timesPageSrc.includes("const pillStr = WorshipSchedule.getShelfDeedRecurrencePill(deed);") &&
        WorshipSchedule.getShelfDeedRecurrencePill({ isMonthly: true, isOccasion: true }) === "شهري" &&
        WorshipSchedule.getShelfDeedRecurrencePill({ isMonthly: false, isOccasion: true }) === "مناسبة اليوم",
        "times.js pillStr must delegate to WorshipSchedule.getShelfDeedRecurrencePill checking deed.isMonthly ('شهري') before deed.isOccasion ('مناسبة اليوم')"
      );
      state.hijri = { year: 1448, month: 4, day: 10 };
      worshipCache.key = "";
      assert(
        WorshipSchedule.DAILY_UNTIMED_SECTIONS.length === 3 &&
        WorshipSchedule.DAILY_UNTIMED_SECTIONS[0]?.key === "today" &&
        WorshipSchedule.DAILY_UNTIMED_SECTIONS[0]?.label === "اليوم",
        "DAILY_UNTIMED_SECTIONS must merge daily/weekly/monthly/annual into a single 'اليوم' section"
      );
      assert(
        !WorshipSchedule.DAILY_UNTIMED_SECTIONS.some(s => ["annual", "monthly", "weekday", "daily_general", "occasions"].includes(s.key)),
        "DAILY_UNTIMED_SECTIONS must not include separate annual/monthly/weekly/daily_general/occasions subsections"
      );
      assert(WorshipSchedule.DAILY_UNTIMED_SECTIONS.some(s => s.key === "purpose_specific" && s.label === "أدعية لحاجات وأغراض محددة"), "DAILY_UNTIMED_SECTIONS must include أدعية لحاجات وأغراض محددة");
      assert(WorshipSchedule.DAILY_UNTIMED_SECTIONS.some(s => s.key === "bedtime" && s.label === "قبل النوم"), "DAILY_UNTIMED_SECTIONS must include قبل النوم");
      assert(WorshipSchedule.getDailyUntimedSection({ id: "occ-1", isOccasion: true, name: "عمل مناسبة" }) === "today", "Occasion untimed deed must categorize under today section");
      assert(WorshipSchedule.getDailyUntimedSection({ id: "wk-1", isWeekly: true, name: "عمل أسبوعي" }) === "today", "Weekly untimed deed must categorize under today section");
      assert(WorshipSchedule.getDailyUntimedSection({ id: "mo-1", isMonthly: true, name: "عمل شهري" }) === "today", "Monthly untimed deed must categorize under today section");
      assert(WorshipSchedule.getDailyUntimedSection(byDeed.get(558)) === "bedtime", "Bedtime deed 558 must categorize under bedtime section");
      assert(WorshipSchedule.getDailyUntimedSection(byDeed.get(542)) === "purpose_specific", "Purpose-specific deed 542 must categorize under purpose_specific section");
      assert(byDeed.get(446)?.parentStationId === "nafila_fajr", `Deed 446 (نافلة صلاة الصبح) must attach to nafila_fajr (got ${JSON.stringify(byDeed.get(446)?.parentStationId)})`);
      for (const id of OFF_TIMES_PAGE_IDS) {
        assert(!byDeed.has(id), `Deed ${id} must not appear on the times page`);
      }

      // 8. نهايات المحطات: لكل محطة بداية ونهاية معروفتان، والظهر تنتهي قبل العصر والمغرب قبل العشاء (مع فضيلة العصر والعشاء وبدونها)
      for (const [fad, ish] of [[false, false], [true, true]]) {
        state.showAsrFadila = fad;
        state.showIshaOpt = ish;
        worshipCache.key = "";
        const coreNow = buildWorshipStations(new Date("2026-12-16T09:00:00Z")).filter(s => s.isCore);
        for (const s of coreNow) {
          const ok = s.time instanceof Date && !Number.isNaN(s.time.getTime()) && s.endTime instanceof Date && !Number.isNaN(s.endTime.getTime()) && s.endTime.getTime() > s.time.getTime();
          assert(ok, `Station ${s.id}: start and end must be valid dates with the end after the start (asrFadila=${fad})`);
        }
        const st = id => coreNow.find(s => s.id === id);
        assert(st("dhuhr") && st("asr") && st("dhuhr").endTime.getTime() < st("asr").endTime.getTime(), `Dhuhr must end before Asr (asrFadila=${fad})`);
        assert(st("maghrib") && st("isha") && st("maghrib").endTime.getTime() < st("isha").endTime.getTime(), `Maghrib must end before Isha (ishaOpt=${ish})`);
        if (!fad) assert(st("dhuhr").time.getTime() === st("asr").time.getTime(), "Without the Asr virtue option Dhuhr and Asr start together");
      }
      state.showAsrFadila = false;
      state.showIshaOpt = false;
      worshipCache.key = "";

      // 9. أقسام الأعمال داخل الصلوات: قبل / أثناء / بعد / أعمال هذا الوقت
      assert(WorshipSchedule.isPrayerPhaseStation("subh") && WorshipSchedule.isPrayerPhaseStation("nafila_dhuhr") && WorshipSchedule.isPrayerPhaseStation("layl"), "Obligatory and recommended prayer stations must use before/during/after sections");
      assert(!WorshipSchedule.isPrayerPhaseStation("shuruq") && !WorshipSchedule.isPrayerPhaseStation("morning_deeds") && !WorshipSchedule.isPrayerPhaseStation("eve_deeds") && !WorshipSchedule.isPrayerPhaseStation("iftar"), "Non-prayer stations (including shuruq) must not use prayer sections");
      assert(WorshipSchedule.PRAYER_PHASES.some(p => p.key === "general" && p.label === "أعمال هذا الوقت"), "PRAYER_PHASES must include the neutral general phase");
      const phaseOf = id => WorshipSchedule.getDeedPrayerPhase(byId.get(id));
      for (const id of [36, 408, 571, 572]) assert(phaseOf(id) === "before", `Deed ${id} must be a before-prayer deed (got ${phaseOf(id)})`);
      for (const id of [364, 439, 440, 442, 443, 446, 577, 578]) assert(phaseOf(id) === "during", `Deed ${id} must be a during-prayer deed (got ${phaseOf(id)})`);
      for (const id of [3, 8, 365, 413, 438]) assert(phaseOf(id) === "after", `Deed ${id} must be an after-prayer deed (got ${phaseOf(id)})`);
      for (const id of [444, 558, 559, 560, 561, 562, 672, 674, 675, 696]) assert(phaseOf(id) === "general", `Bedtime/wake-up deed ${id} must default to the general phase (got ${phaseOf(id)})`);
    }
  );

  return {
    name: "fasting-taxonomy",
    ok: errors.length === 0,
    errors,
    summary: `${CANONICAL_SHELF_ORDER.length} categories (incl. تعلم), fasting classification + imsak/iftar stations + filters, 12 standalone day-hour deeds, isMonthly badges (#207/#209), morning_deeds removal, and نافلة الصبح attachment verified`
  };
}

const POST_PRAYER_IDS = [413, 438, 131, 132, 133];
const DAILY_POST_PRAYER_IDS = [413, 438];
const DAILY_PRE_PRAYER_IDS = [408];
const BEDTIME_ISHA_IDS = [444, 558, 559, 560, 675, 696];
const DAYTIME_DUAL_PHASE_IDS = [191, 192, 195, 196, 238];
const MORNING_EVENING_IDS = [9, 447, 448, 552, 554, 556, 557];
const GHUROOB_EVENING_IDS = [9, 447, 448, 554, 556, 557];
const MULTI_HOUR_SUNRISE_IDS = [304, 207, 257, 258, 259, 261, 262];

function buildContextForTimestamp(now, showShuruq = false) {
  const baseTimes = PrayerTiming.computePrayerTimes(
    BAGHDAD_COORDS,
    now,
    PrayerTiming.DEFAULT_TIMING_SETTINGS,
    { timeZone: BAGHDAD_TZ }
  );
  const prevDay = PrayerTiming.shiftCalendarDate(now, -1, BAGHDAD_TZ);
  const nextDay = PrayerTiming.shiftCalendarDate(now, 1, BAGHDAD_TZ);
  const prevBaseTimes = PrayerTiming.computePrayerTimes(
    BAGHDAD_COORDS,
    prevDay,
    PrayerTiming.DEFAULT_TIMING_SETTINGS,
    { timeZone: BAGHDAD_TZ }
  );
  const nextBaseTimes = PrayerTiming.computePrayerTimes(
    BAGHDAD_COORDS,
    nextDay,
    PrayerTiming.DEFAULT_TIMING_SETTINGS,
    { timeZone: BAGHDAD_TZ }
  );
  const scheduleCtx = WorshipSchedule.resolveScheduleTimeContext({
    now,
    baseTimes,
    prevBaseTimes,
    nextBaseTimes,
    showAsrFadila: false,
    showIshaOpt: false
  });
  const coreStations = WorshipSchedule.buildCoreWorshipStations({
    ...scheduleCtx,
    showShuruq: Boolean(showShuruq),
    showAsrFadila: false,
    showIshaOpt: false
  });
  const dayCtx = WorshipSchedule.resolveIslamicDayContext({
    now,
    pt: scheduleCtx.calendarDayPt,
    prevPt: prevBaseTimes.pt,
    nextPt: nextBaseTimes.pt,
    timeZone: BAGHDAD_TZ
  });
  const daySpanMs = Math.max(3600000, scheduleCtx.schedulePt.sunset - scheduleCtx.schedulePt.sunrise);
  const timingCtx = {
    ...scheduleCtx,
    pt: scheduleCtx.schedulePt,
    eveningSunset: scheduleCtx.eveSunset,
    sunnah: scheduleCtx.eveningSunnah,
    ongoingSunnah: scheduleCtx.ongoingNight,
    dhuhrEnd: scheduleCtx.schedulePt.sunset,
    maghribEnd: scheduleCtx.endOfNight,
    nightStart: dayCtx.nightStart,
    nightEnd: dayCtx.nightEnd,
    solarPhase: dayCtx.solarPhase,
    islamicDow: dayCtx.islamicDow,
    sunsetRolled: dayCtx.sunsetRolled,
    now,
    hourStepMs: daySpanMs / 12
  };
  return { baseTimes, scheduleCtx, coreStations, timingCtx, dayCtx };
}

function resolveDeedStationDirect(item, ctx, matchedAsEve = false, showShuruq = false) {
  const ew = item.execution_window;
  const classified = classifyWorshipItem(item);
  const effectiveAnchor = item.schedule_anchor || classified.anchor || (ew && ew.start_anchor) || "fajr";
  const resolvedWindow = resolveExecutionWindow(ew, ctx.timingCtx, matchedAsEve);
  const parentStationId = WorshipSchedule.resolveParentStationId(
    item,
    "timed",
    effectiveAnchor,
    classified,
    Boolean(showShuruq),
    matchedAsEve,
    {
      resolvedWindow,
      coreStations: ctx.coreStations,
      now: ctx.timingCtx.now
    }
  );
  return { resolvedWindow, parentStationId };
}

function getStationById(coreStations, id) {
  return coreStations.find(st => st && st.id === id) || null;
}

function validateDynamicStationAttachment(datasets) {
  const errors = [];
  const full = datasets?.full ?? readJson("data/mafatih_full.json");
  const buckets = datasets?.buckets ?? readJson("data/calendar_schedule.json").buckets;

  if (!Array.isArray(full) || full.length === 0) {
    errors.push("data/mafatih_full.json must be a non-empty array");
    return { name: "dynamic-station-attachment", ok: false, errors, summary: "empty dataset" };
  }

  const byId = new Map(full.map(it => [it.id, it]));
  const allTargetIds = new Set([
    ...POST_PRAYER_IDS,
    ...DAILY_POST_PRAYER_IDS,
    ...DAILY_PRE_PRAYER_IDS,
    ...BEDTIME_ISHA_IDS,
    404,
    410,
    433,
    461,
    52,
    182,
    543,
    ...DAYTIME_DUAL_PHASE_IDS,
    ...MORNING_EVENING_IDS,
    ...MULTI_HOUR_SUNRISE_IDS
  ]);
  for (const id of allTargetIds) {
    if (!byId.has(id)) {
      errors.push(`Missing required deed ID ${id} in data/mafatih_full.json`);
    }
  }
  if (errors.length > 0) {
    return { name: "dynamic-station-attachment", ok: false, errors, summary: "missing target deeds" };
  }

  // Save and restore global state around buildWorshipStations calls
  withWorshipEnv(
    {
      data: full,
      dataById: byId,
      dailyItems: full.filter(it => it.execution_window && it.execution_window.recurrence === "daily"),
      hijriDayBuckets: buckets,
      stateOverrides: {
        showShuruq: false,
        showAsrFadila: false,
        showIshaOpt: false
      },
      stateKeys: ["hijri"]
    },
    () => {

    // 1. 14:00 Baghdad time on 2026-06-21 (UTC+3 -> 11:00Z)
    const t1400 = new Date("2026-06-21T11:00:00Z");
    const ctx1400 = buildContextForTimestamp(t1400);
    const activeDaytimeStations = new Set(["dhuhr", "asr"]);

    for (const id of POST_PRAYER_IDS) {
      const item = byId.get(id);
      const { resolvedWindow, parentStationId } = resolveDeedStationDirect(item, ctx1400, false);
      if (!resolvedWindow || !activeDaytimeStations.has(resolvedWindow.trigger)) {
        errors.push(`14:00 ID ${id}: expected trigger in [dhuhr, asr], got ${JSON.stringify(resolvedWindow?.trigger)}`);
      }
      if (!activeDaytimeStations.has(parentStationId)) {
        errors.push(`14:00 ID ${id}: expected parentStationId in [dhuhr, asr], got ${JSON.stringify(parentStationId)}`);
      }
    }

    for (const id of DAYTIME_DUAL_PHASE_IDS) {
      const item = byId.get(id);
      const { resolvedWindow, parentStationId } = resolveDeedStationDirect(item, ctx1400, false);
      if (!resolvedWindow || !(t1400 >= resolvedWindow.start && t1400 <= resolvedWindow.end)) {
        errors.push(`14:00 dual-phase ID ${id}: expected active daytime resolvedWindow`);
      }
      if (!activeDaytimeStations.has(parentStationId)) {
        errors.push(`14:00 dual-phase ID ${id}: expected active daytime station [dhuhr, asr], got ${JSON.stringify(parentStationId)}`);
      }
    }

    // Also verify buildWorshipStations end-to-end at 14:00
    const stations1400 = buildWorshipStations(t1400);
    const entry1400ById = new Map(stations1400.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of DAILY_POST_PRAYER_IDS) {
      const st = entry1400ById.get(id);
      if (!st || !activeDaytimeStations.has(st.parentStationId)) {
        errors.push(`14:00 buildWorshipStations ID ${id}: expected dhuhr/asr, got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    for (const id of DAILY_PRE_PRAYER_IDS) {
      const st = entry1400ById.get(id);
      if (!st || st.parentStationId === "anytime_daily" || st.parentStationId !== "asr") {
        errors.push(`14:00 buildWorshipStations pre-prayer ID ${id}: expected 'asr', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    const st410At1400 = entry1400ById.get(410);
    if (!st410At1400 || st410At1400.parentStationId !== "bayn") {
      errors.push(`14:00 buildWorshipStations ID 410: expected 'bayn', got ${JSON.stringify(st410At1400?.parentStationId)}`);
    }
    const st461At1400 = entry1400ById.get(461);
    if (!st461At1400 || st461At1400.parentStationId !== "anytime_daily") {
      errors.push(`14:00 buildWorshipStations ID 461: expected 'anytime_daily', got ${JSON.stringify(st461At1400?.parentStationId)}`);
    }
    if (entry1400ById.has(543)) {
      errors.push("14:00 buildWorshipStations ID 543: excluded talisman must not appear on daily timeline");
    }
    for (const id of BEDTIME_ISHA_IDS) {
      const st = entry1400ById.get(id);
      if (!st || st.parentStationId !== "anytime_daily") {
        errors.push(`14:00 buildWorshipStations bedtime ID ${id}: expected 'anytime_daily' (moved out of isha), got ${JSON.stringify(st?.parentStationId)}`);
      }
    }

    // 2. 19:05 Baghdad time on 2026-06-21 (UTC+3 -> 16:05Z, during active Ghuroob)
    const t1905 = new Date("2026-06-21T16:05:00Z");
    const stations1905 = buildWorshipStations(t1905);
    const core1905 = worshipCache.coreStations || [];
    const entry1905ById = new Map(stations1905.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    const endedMorningStations = new Set(["subh", "bayn", "morning_deeds"]);

    for (const id of MORNING_EVENING_IDS) {
      const entry = entry1905ById.get(id);
      if (!entry) {
        errors.push(`19:05 buildWorshipStations: missing morning-evening deed ID ${id}`);
        continue;
      }
      if (endedMorningStations.has(entry.parentStationId)) {
        errors.push(`19:05 ID ${id}: attached to ended morning station ${JSON.stringify(entry.parentStationId)}`);
      }
      const parentCore = getStationById(core1905, entry.parentStationId);
      if (!parentCore || t1905 > parentCore.endTime) {
        errors.push(`19:05 ID ${id}: parent station ${JSON.stringify(entry.parentStationId)} is already ended`);
      }
      if (GHUROOB_EVENING_IDS.includes(id) && entry.parentStationId !== "ghuroob") {
        errors.push(`19:05 ID ${id}: expected ghuroob during active Ghuroob, got ${JSON.stringify(entry.parentStationId)}`);
      }
      if (id === 552 && entry.parentStationId !== "maghrib") {
        errors.push(`19:05 ID 552: expected upcoming maghrib, got ${JSON.stringify(entry.parentStationId)}`);
      }
    }

    // 3. 19:20 Baghdad time on 2026-06-21 (UTC+3 -> 16:20Z, after sunset ~19:15 and before Maghrib ~19:35)
    const t1920 = new Date("2026-06-21T16:20:00Z");
    const ctx1920 = buildContextForTimestamp(t1920);
    for (const id of POST_PRAYER_IDS) {
      const item = byId.get(id);
      const isAnnualRamadan = id === 131 || id === 132 || id === 133;
      const { resolvedWindow, parentStationId } = resolveDeedStationDirect(item, ctx1920, isAnnualRamadan);
      if (!resolvedWindow || resolvedWindow.trigger !== "maghrib") {
        errors.push(`19:20 ID ${id}: expected trigger 'maghrib', got ${JSON.stringify(resolvedWindow?.trigger)}`);
      } else {
        const startDateKey = TzDate.getCivilDateKey(resolvedWindow.start, BAGHDAD_TZ);
        if (startDateKey !== "2026-06-21") {
          errors.push(`19:20 ID ${id}: expected tonight's Maghrib (2026-06-21), got ${startDateKey}`);
        }
      }
      if (parentStationId !== "maghrib") {
        errors.push(`19:20 ID ${id}: expected parentStationId 'maghrib', got ${JSON.stringify(parentStationId)}`);
      }
    }

    const stations1920 = buildWorshipStations(t1920);
    const entry1920ById = new Map(stations1920.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [...DAILY_POST_PRAYER_IDS, ...DAILY_PRE_PRAYER_IDS]) {
      const st = entry1920ById.get(id);
      if (!st || st.parentStationId !== "maghrib") {
        errors.push(`19:20 buildWorshipStations ID ${id}: expected 'maghrib', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    for (const id of [...BEDTIME_ISHA_IDS, 461]) {
      const st = entry1920ById.get(id);
      if (!st || st.parentStationId !== "anytime_daily") {
        errors.push(`19:20 buildWorshipStations bedtime/untimed ID ${id}: expected 'anytime_daily', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }

    // 4. Crossing from Asr into Ghuroob (sunset - 15m) changes getPrayerPeriodBucket and getWorshipCacheKey
    const sunsetMs = ctx1400.baseTimes.pt.sunset.getTime();
    const beforeGhuroob = new Date(sunsetMs - 16 * 60000);
    const inGhuroob = new Date(sunsetMs - 14 * 60000);
    const bucketBefore = PrayerTiming.getPrayerPeriodBucket(beforeGhuroob, ctx1400.baseTimes, {
      showAsrFadila: false,
      showIshaOpt: false
    });
    const bucketIn = PrayerTiming.getPrayerPeriodBucket(inGhuroob, ctx1400.baseTimes, {
      showAsrFadila: false,
      showIshaOpt: false
    });
    if (bucketBefore === bucketIn) {
      errors.push(`Ghuroob transition did not change getPrayerPeriodBucket (both returned ${bucketBefore})`);
    }
    const cacheKeyBefore = getWorshipCacheKey(beforeGhuroob);
    const cacheKeyIn = getWorshipCacheKey(inGhuroob);
    if (cacheKeyBefore === cacheKeyIn) {
      errors.push("Ghuroob transition did not invalidate getWorshipCacheKey");
    }

    // 5. Daylight hours 5 & 6 (IDs 453, 454) render as standalone_timed cards before Dhuhr
    const t1030 = new Date("2026-06-21T07:30:00Z"); // 10:30 Baghdad (before Dhuhr ~12:04)
    const stations1030 = buildWorshipStations(t1030);
    const entry1030ById = new Map(stations1030.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [453, 454]) {
      const st = entry1030ById.get(id);
      if (!st || st.parentStationId !== "standalone_timed" || !st.isStandaloneTimed) {
        errors.push(`10:30 day_hour ID ${id}: expected 'standalone_timed', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }

    // 6. Bayn starts at Fajr (cache key invalidation across Fajr & early bayn deeds stay in active bayn) + bedtime cache key invalidation
    const fajrMs = ctx1400.baseTimes.pt.fajr.getTime();
    const beforeFajr = new Date(fajrMs - 5 * 60000);
    const fajrPlus5 = new Date(fajrMs + 5 * 60000);
    const fajrPlus16 = new Date(fajrMs + 16 * 60000);
    const afterBayn = new Date(fajrMs + 25 * 60000);
    if (getWorshipCacheKey(beforeFajr) === getWorshipCacheKey(fajrPlus5)) {
      errors.push("Crossing fajr (bayn start) did not invalidate getWorshipCacheKey");
    }
    const stationsFajrPlus5 = buildWorshipStations(fajrPlus5);
    const coreFajrPlus5 = worshipCache.coreStations || [];
    const baynCoreAtFajr5 = getStationById(coreFajrPlus5, "bayn");
    if (!baynCoreAtFajr5 || baynCoreAtFajr5.time.getTime() !== fajrMs) {
      errors.push(`bayn core station must start at Fajr (${new Date(fajrMs).toISOString()}), got ${baynCoreAtFajr5?.time?.toISOString()}`);
    }
    const entryFajrPlus5 = new Map(stationsFajrPlus5.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [404, 410]) {
      const stEarly = entryFajrPlus5.get(id);
      if (!stEarly || stEarly.parentStationId !== "bayn") {
        errors.push(`Early bayn ID ${id} at fajr+5m: expected 'bayn', got ${JSON.stringify(stEarly?.parentStationId)}`);
      }
    }

    const midMs = ctx1400.baseTimes.sunnah.middleOfTheNight.getTime();
    const beforeBedtime = new Date(midMs - 30 * 60000);
    const inBedtime = new Date(midMs - 10 * 60000);
    if (getWorshipCacheKey(beforeBedtime) === getWorshipCacheKey(inBedtime)) {
      errors.push("Crossing middleOfTheNight - 25m did not invalidate getWorshipCacheKey");
    }

    // 7. Twilight ghuroob & sunset->maghrib practice deeds stay active at 19:20 (after sunset, before Maghrib) and roll to next day at 20:00 & 02:00
    const SUNSET_MAGHRIB_11 = [441, 550, 9, 447, 448, 554, 556, 557];
    const core1920 = worshipCache.coreStations || [];
    const ghuroob1920 = getStationById(core1920, "ghuroob");
    if (!ghuroob1920 || !(t1920 >= ghuroob1920.time && t1920 <= ghuroob1920.endTime)) {
      errors.push("19:20 (after sunset, before Maghrib): ghuroob core station must stay active until eveningPt.maghrib");
    }
    for (const id of SUNSET_MAGHRIB_11) {
      const st = entry1920ById.get(id);
      if (!st || !(t1920 >= st.time && t1920 <= st.endTime) || st.parentStationId !== "ghuroob") {
        errors.push(`19:20 sunset->maghrib ID ${id}: expected active window attached to ghuroob, got parent=${JSON.stringify(st?.parentStationId)}`);
      }
    }
    const t2000 = new Date("2026-06-21T17:00:00Z"); // 20:00 Baghdad (after Maghrib ~19:35)
    const stations2000 = buildWorshipStations(t2000);
    const entry2000ById = new Map(stations2000.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [441, 550]) {
      const st = entry2000ById.get(id);
      const durMins = st ? Math.round((st.endTime.getTime() - st.time.getTime()) / 60000) : -1;
      if (!st || TzDate.getCivilDateKey(st.time, BAGHDAD_TZ) !== "2026-06-22" || durMins === 30) {
        errors.push(`20:00 sunset->maghrib ID ${id}: expected paired next-day astronomical window, got date=${st && TzDate.getCivilDateKey(st.time, BAGHDAD_TZ)} dur=${durMins}m`);
      }
    }

    // 8. Maghrib->Isha deeds (IDs 106, 181, 552) keep positive duration under showIshaOpt=false and invalidate at astronomical Isha
    const maghribPlus5 = new Date(ctx1400.baseTimes.pt.maghrib.getTime() + 5 * 60000);
    const ishaPlus5 = new Date(ctx1400.baseTimes.pt.isha.getTime() + 5 * 60000);
    const ctxMag5 = buildContextForTimestamp(maghribPlus5);
    for (const id of [106, 181, 552]) {
      const item = byId.get(id);
      if (!item) continue;
      const isEveOcc = id === 106 || id === 181;
      const { resolvedWindow, parentStationId } = resolveDeedStationDirect(item, ctxMag5, isEveOcc);
      const durMs = resolvedWindow ? (resolvedWindow.end.getTime() - resolvedWindow.start.getTime()) : 0;
      if (!resolvedWindow || durMs <= 0 || resolvedWindow.end.getTime() !== ctxMag5.scheduleCtx.eveningPt.isha.getTime()) {
        errors.push(`Maghrib+5m showIshaOpt=false ID ${id}: expected positive maghrib->isha window ending at astronomical isha, got durMs=${durMs}`);
      }
      if (parentStationId !== "maghrib") {
        errors.push(`Maghrib+5m ID ${id}: expected parentStationId 'maghrib', got ${JSON.stringify(parentStationId)}`);
      }
    }
    const bucketBeforeIsha = PrayerTiming.getPrayerPeriodBucket(maghribPlus5, ctx1400.baseTimes, { showAsrFadila: false, showIshaOpt: false });
    const bucketAfterIsha = PrayerTiming.getPrayerPeriodBucket(ishaPlus5, ctx1400.baseTimes, { showAsrFadila: false, showIshaOpt: false });
    if (bucketBeforeIsha === bucketAfterIsha) {
      errors.push(`Astronomical Isha transition under showIshaOpt=false did not change getPrayerPeriodBucket (both ${bucketBeforeIsha})`);
    }
    if (getWorshipCacheKey(maghribPlus5) === getWorshipCacheKey(ishaPlus5)) {
      errors.push("Astronomical Isha transition under showIshaOpt=false did not invalidate getWorshipCacheKey");
    }

    // 9. Runtime execution_window precedence guard (explicit schedule_mode:"anytime" daily etiquette 405-407 untimed; generic full-day 462-468 untimed; pre-midnight layl -> isha)
    // آداب الخلاء والوضوء والمسجد (405-407) صارت من صنف «تعلم» وخرجت من صفحة الأوقات
    for (const id of [405, 406, 407]) {
      if (entry1400ById.has(id)) {
        errors.push(`Times page: etiquette/learning ID ${id} must not appear on the daily timeline`);
      }
    }
    for (const id of [462, 463, 464, 465, 467]) {
      const st = entry1400ById.get(id);
      if (!st || !st.untimed || st.parentStationId !== "anytime_daily") {
        errors.push(`Runtime execution_window precedence: generic full-day ID ${id} must remain untimed (anytime_daily)`);
      }
    }
    const preMidFakeItem = {
      id: 9999,
      title: "دعاء قبل النوم",
      main: "أعمال الليل",
      type: "أدعية",
      schedule_mode: "timed",
      schedule_anchor: "layl",
      execution_window: { recurrence: "daily", start_anchor: "isha", end_anchor: "midnight", start_offset_mins: 10, end_offset_mins: 0 }
    };
    const preMidParent = WorshipSchedule.resolveParentStationId(preMidFakeItem, "timed", "layl", { isTalisman: false, isAntiSihr: false }, false, false, {
      resolvedWindow: { start: ctx1400.baseTimes.pt.isha, end: ctx1400.baseTimes.sunnah.middleOfTheNight, startAnchor: "isha", endAnchor: "midnight" },
      coreStations: ctx1400.coreStations,
      now: t1400
    });
    if (preMidParent !== "isha") {
      errors.push(`Pre-midnight window ending at midnight with legacy anchor 'layl': expected 'isha', got ${JSON.stringify(preMidParent)}`);
    }

    // 10. Weekly eve nocturnal windows (IDs 18, 51; reference_notes 17, 394 excluded) and dual weekly/annual match-origin (IDs 51, 304)
    const fridayEveNow = new Date("2026-12-17T15:30:00Z"); // Thursday 18:30 Baghdad (after sunset -> Friday Eve)
    state.hijri = { year: 1448, month: 7, day: 8 };
    worshipCache.key = "";
    const fridayEveStations = buildWorshipStations(fridayEveNow);
    const fridayEveById = new Map(fridayEveStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [18, 51]) {
      const st = fridayEveById.get(id);
      const durMs = st && st.time && st.endTime ? (st.endTime.getTime() - st.time.getTime()) : 0;
      if (!st || st.untimed || st.parentStationId !== "eve_deeds" || durMs <= 0) {
        errors.push(`Friday Eve weekly nocturnal ID ${id}: expected timed eve_deeds window, got untimed=${st?.untimed} parent=${JSON.stringify(st?.parentStationId)} durMs=${durMs}`);
      }
    }
    for (const refId of [17, 394]) {
      if (fridayEveById.has(refId)) {
        errors.push(`Friday Eve reference_note ID ${refId}: must not appear in scheduled worship stations`);
      }
    }
    const id51OnOrdFri = fridayEveById.get(51);
    if (!id51OnOrdFri || !id51OnOrdFri.isWeekly || id51OnOrdFri.isOccasion || WorshipSchedule.getDeedSpecificityTier(id51OnOrdFri) !== 3) {
      errors.push(`Ordinary Friday Eve ID 51: expected isWeekly=true isOccasion=false tier=3, got weekly=${id51OnOrdFri?.isWeekly} occ=${id51OnOrdFri?.isOccasion} tier=${id51OnOrdFri && WorshipSchedule.getDeedSpecificityTier(id51OnOrdFri)}`);
    }

    const shaban15EveNow = new Date("2027-01-22T16:30:00Z"); // Friday 19:30 Baghdad (after sunset -> Saturday Eve, 15 Sha'ban 1448 Eve)
    state.hijri = { year: 1448, month: 8, day: 15 };
    worshipCache.key = "";
    const shaban15Stations = buildWorshipStations(shaban15EveNow);
    const id51OnShaban15 = shaban15Stations.find(s => s.rawItem && s.rawItem.id === 51);
    if (!id51OnShaban15 || !id51OnShaban15.isOccasion || WorshipSchedule.getDeedSpecificityTier(id51OnShaban15) !== 1) {
      errors.push(`15 Sha'ban Eve ID 51: expected isOccasion=true tier=1, got occ=${id51OnShaban15?.isOccasion} tier=${id51OnShaban15 && WorshipSchedule.getDeedSpecificityTier(id51OnShaban15)}`);
    }

    const ordFridayDayNow = new Date("2026-12-18T07:00:00Z"); // Friday 10:00 Baghdad
    state.hijri = { year: 1448, month: 7, day: 8 };
    worshipCache.key = "";
    const ordFridayStations = buildWorshipStations(ordFridayDayNow);
    const id304OnOrdFri = ordFridayStations.find(s => s.rawItem && s.rawItem.id === 304);
    if (!id304OnOrdFri || !id304OnOrdFri.isWeekly || id304OnOrdFri.isOccasion || WorshipSchedule.getDeedSpecificityTier(id304OnOrdFri) !== 3) {
      errors.push(`Ordinary Friday ID 304: expected isWeekly=true isOccasion=false tier=3, got weekly=${id304OnOrdFri?.isWeekly} occ=${id304OnOrdFri?.isOccasion} tier=${id304OnOrdFri && WorshipSchedule.getDeedSpecificityTier(id304OnOrdFri)}`);
    }

    const shawwal1DayNow = new Date("2027-03-09T07:00:00Z"); // Tuesday 10:00 Baghdad (non-Friday -> 1 Shawwal 1448)
    state.hijri = { year: 1448, month: 10, day: 1 };
    worshipCache.key = "";
    const shawwal1Stations = buildWorshipStations(shawwal1DayNow);
    const id304OnShawwal1 = shawwal1Stations.find(s => s.rawItem && s.rawItem.id === 304);
    if (!id304OnShawwal1 || !id304OnShawwal1.isOccasion || WorshipSchedule.getDeedSpecificityTier(id304OnShawwal1) !== 1) {
      errors.push(`1 Shawwal ID 304: expected isOccasion=true tier=1, got occ=${id304OnShawwal1?.isOccasion} tier=${id304OnShawwal1 && WorshipSchedule.getDeedSpecificityTier(id304OnShawwal1)}`);
    }

    // 11. Explicit end_anchor in resolvePrayerTriggerWindow (Maghrib->Isha & Dhuhr->Asr) + astronomical Asr bucket split
    state.showAsrFadila = false;
    state.showIshaOpt = false;
    const dhuhrPlus5 = new Date(ctx1400.baseTimes.pt.dhuhr.getTime() + 5 * 60000);
    const asrPlus5 = new Date(ctx1400.baseTimes.pt.asr.getTime() + 5 * 60000);
    const ctxDhuhr5 = buildContextForTimestamp(dhuhrPlus5);
    for (const id of [150, 6, 442, 429]) {
      const item = byId.get(id);
      if (!item) continue;
      const { resolvedWindow } = resolveDeedStationDirect(item, ctxMag5, id === 150);
      if (!resolvedWindow || resolvedWindow.end.getTime() !== ctxMag5.scheduleCtx.eveningPt.isha.getTime()) {
        errors.push(`Prayer trigger end_anchor='isha' ID ${id}: expected end at astronomical Isha, got ${resolvedWindow?.end?.toISOString()}`);
      }
    }
    for (const id of [4, 439]) {
      const item = byId.get(id);
      if (!item) continue;
      const { resolvedWindow } = resolveDeedStationDirect(item, ctxDhuhr5, false);
      if (!resolvedWindow || resolvedWindow.end.getTime() !== ctxDhuhr5.scheduleCtx.dayPt.asr.getTime()) {
        errors.push(`Prayer trigger end_anchor='asr' ID ${id}: expected end at astronomical Asr, got ${resolvedWindow?.end?.toISOString()}`);
      }
    }
    const item573 = byId.get(573);
    if (item573) {
      const { resolvedWindow } = resolveDeedStationDirect(item573, ctxDhuhr5, false);
      const expectedStart = ctxDhuhr5.scheduleCtx.pt.dhuhr.getTime() - 5 * 60000;
      const expectedEnd = ctxDhuhr5.scheduleCtx.pt.dhuhr.getTime() + 20 * 60000;
      if (!resolvedWindow || resolvedWindow.start.getTime() !== expectedStart || resolvedWindow.end.getTime() !== expectedEnd) {
        errors.push(`Zawal trigger_position='before' ID 573: expected dhuhr-5m..dhuhr+20m, got ${resolvedWindow?.start?.toISOString()}..${resolvedWindow?.end?.toISOString()}`);
      }
    }
    for (const id of [3, 104]) {
      const item = byId.get(id);
      if (!item) continue;
      const { resolvedWindow } = resolveDeedStationDirect(item, ctxDhuhr5, false);
      if (!resolvedWindow || resolvedWindow.end.getTime() !== ctxDhuhr5.scheduleCtx.dayPt.sunset.getTime()) {
        errors.push(`Five-prayer trigger ID ${id} at Dhuhr: expected sunset end, got ${resolvedWindow?.end?.toISOString()}`);
      }
    }
    const bucketBeforeAsr = PrayerTiming.getPrayerPeriodBucket(dhuhrPlus5, ctx1400.baseTimes, { showAsrFadila: false, showIshaOpt: false });
    const bucketAfterAsr = PrayerTiming.getPrayerPeriodBucket(asrPlus5, ctx1400.baseTimes, { showAsrFadila: false, showIshaOpt: false });
    if (bucketBeforeAsr === bucketAfterAsr) {
      errors.push(`Astronomical Asr transition under showAsrFadila=false did not change getPrayerPeriodBucket (both ${bucketBeforeAsr})`);
    }

    // 12. Exact next-transition expiry in worshipCache (isWorshipCacheValid & backward clock jump)
    worshipCache.key = "";
    worshipCache.stations = null;
    const revBefore = worshipCache.revision || 0;
    buildWorshipStations(dhuhrPlus5);
    if (!isWorshipCacheValid(dhuhrPlus5)) {
      errors.push("isWorshipCacheValid must return true immediately after buildWorshipStations");
    }
    if (!Number.isFinite(worshipCache.nextTransitionMs) || worshipCache.nextTransitionMs <= dhuhrPlus5.getTime()) {
      errors.push(`worshipCache.nextTransitionMs must be a finite future boundary (got ${worshipCache.nextTransitionMs})`);
    }
    if (isWorshipCacheValid(new Date(worshipCache.nextTransitionMs))) {
      errors.push("isWorshipCacheValid must return false at exact nextTransitionMs boundary");
    }
    if (Number.isFinite(worshipCache.validFromMs) && isWorshipCacheValid(new Date(worshipCache.validFromMs - 1))) {
      errors.push("isWorshipCacheValid must return false when clock steps backward before validFromMs");
    }
    const revAfterBuild = worshipCache.revision;
    if (!(revAfterBuild > revBefore)) {
      errors.push(`worshipCache.revision must increment on rebuild (${revBefore} -> ${revAfterBuild})`);
    }

    // 13. ID 182 (1–9 Dhu al-Hijjah) dual after-Fajr & before-Maghrib attachment + virtue reference_notes (39, 391, 396–400, 412, 425) exclusion
    const item182 = byId.get(182);
    if (!item182) {
      errors.push("Missing required deed ID 182 in data/mafatih_full.json");
    } else {
      const ctxMorning182 = buildContextForTimestamp(afterBayn);
      const morning182 = resolveDeedStationDirect(item182, ctxMorning182, false);
      if (
        !morning182.resolvedWindow ||
        morning182.resolvedWindow.startAnchor !== "fajr" ||
        morning182.resolvedWindow.endAnchor !== "sunrise" ||
        morning182.parentStationId !== "bayn"
      ) {
        errors.push(`ID 182 morning (fajr+25m): expected fajr->sunrise attached to 'bayn', got window=${morning182.resolvedWindow?.startAnchor}->${morning182.resolvedWindow?.endAnchor} parent=${JSON.stringify(morning182.parentStationId)}`);
      }
      const ctxGhuroob182 = buildContextForTimestamp(t1905);
      const ghuroob182 = resolveDeedStationDirect(item182, ctxGhuroob182, false);
      if (
        !ghuroob182.resolvedWindow ||
        ghuroob182.resolvedWindow.startAnchor !== "sunset" ||
        ghuroob182.resolvedWindow.endAnchor !== "maghrib" ||
        ghuroob182.parentStationId !== "ghuroob"
      ) {
        errors.push(`ID 182 Ghuroob (19:05): expected sunset->maghrib attached to 'ghuroob', got window=${ghuroob182.resolvedWindow?.startAnchor}->${ghuroob182.resolvedWindow?.endAnchor} parent=${JSON.stringify(ghuroob182.parentStationId)}`);
      }
    }
    for (const refVirtueId of [39, 391, 396, 397, 398, 399, 400, 412, 425]) {
      if (entry1400ById.has(refVirtueId) || entry1905ById.has(refVirtueId) || entry1920ById.has(refVirtueId)) {
        errors.push(`Virtue reference_note ID ${refVirtueId}: must not appear in scheduled worship stations`);
      }
    }

    // 14. Ramadan Sahar deeds (140, 141, 142, 144, 145) activate on an active card at last_third and move to sahar at Fajr-45m
    const ramadanBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, new Date("2026-03-10T21:00:00Z"), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
    const lastThirdPlus10 = new Date(ramadanBase.sunnah.lastThirdOfTheNight.getTime() + 10 * 60000);
    const saharActiveTime = new Date(ramadanBase.nextFajr.getTime() - 20 * 60000);
    state.hijri = { year: 1447, month: 9, day: 21 };
    worshipCache.key = "";
    const ramadanLastThirdStations = buildWorshipStations(lastThirdPlus10);
    const ramadanLastThirdCore = worshipCache.coreStations || [];
    const ramadanLastThirdById = new Map(ramadanLastThirdStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [140, 141, 142, 144, 145]) {
      const st = ramadanLastThirdById.get(id);
      const parentCore = st ? getStationById(ramadanLastThirdCore, st.parentStationId) : null;
      if (!st || !parentCore || lastThirdPlus10 < parentCore.time || lastThirdPlus10 > parentCore.endTime) {
        errors.push(`Ramadan last_third+10m ID ${id}: expected active parent station, got ${JSON.stringify(st?.parentStationId)}`);
      } else {
        const parentCat = WorshipSchedule.getStationFilterCategory(parentCore);
        if (parentCat === "nightPrayer" || parentCat === "nawafil") {
          errors.push(`Ramadan last_third+10m ID ${id}: parent station ${JSON.stringify(parentCore.id)} must remain visible under DEFAULT_TIMER_FILTERS (got category ${parentCat})`);
        }
      }
    }
    worshipCache.key = "";
    const ramadanSaharStations = buildWorshipStations(saharActiveTime);
    const ramadanSaharById = new Map(ramadanSaharStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [140, 141, 142, 144, 145]) {
      const st = ramadanSaharById.get(id);
      if (!st || st.parentStationId !== "sahar") {
        errors.push(`Ramadan Fajr-20m ID ${id}: expected parentStationId 'sahar', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }

    // 14b. Pre-prayer supplications (IDs 408, 571, 572) remain attached to their target prayer stations during [prayer - 5m, prayer) and do not spawn sahar on non-Ramadan nights
    const preFajrDayBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, new Date("2026-07-21T09:00:00Z"), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
    const fajrMinus10 = new Date(preFajrDayBase.pt.fajr.getTime() - 10 * 60000);
    const fajrMinus3 = new Date(preFajrDayBase.pt.fajr.getTime() - 3 * 60000);
    state.hijri = { year: 1448, month: 2, day: 6 };
    worshipCache.key = "";
    const fajrMinus10Stations = buildWorshipStations(fajrMinus10);
    const fajrMinus10ById = new Map(fajrMinus10Stations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [408, 571, 572]) {
      const st = fajrMinus10ById.get(id);
      if (!st || st.parentStationId !== "subh") {
        errors.push(`Pre-Fajr (Fajr-10m) ID ${id}: expected parentStationId 'subh', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    worshipCache.key = "";
    const fajrMinus3Stations = buildWorshipStations(fajrMinus3);
    const fajrMinus3ById = new Map(fajrMinus3Stations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [408, 571, 572]) {
      const st = fajrMinus3ById.get(id);
      if (!st || st.parentStationId !== "subh") {
        errors.push(`Pre-Fajr (Fajr-3m) ID ${id}: expected parentStationId 'subh', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    const fajrMinus3Filtered = WorshipSchedule.filterWorshipSchedule(
      worshipCache.coreStations || [],
      worshipCache.groupedMafatih || null,
      worshipCache.anytimeDeeds || [],
      WorshipSchedule.DEFAULT_TIMER_FILTERS
    );
    if (fajrMinus3Filtered.coreStations.some(s => s && s.id === "sahar")) {
      errors.push("Pre-Fajr (Fajr-3m non-Ramadan): filterWorshipSchedule must hide empty 'sahar' station");
    }

    const maghribMinus3 = new Date(preFajrDayBase.pt.maghrib.getTime() - 3 * 60000);
    worshipCache.key = "";
    const maghribMinus3Stations = buildWorshipStations(maghribMinus3);
    const maghribMinus3ById = new Map(maghribMinus3Stations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [408, 571, 572]) {
      const st = maghribMinus3ById.get(id);
      if (!st || st.parentStationId !== "maghrib") {
        errors.push(`Pre-Maghrib (Maghrib-3m) ID ${id}: expected parentStationId 'maghrib', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }

    state.showAsrFadila = true;
    const asrMinus3 = new Date(preFajrDayBase.pt.asr.getTime() - 3 * 60000);
    worshipCache.key = "";
    const asrMinus3Stations = buildWorshipStations(asrMinus3);
    const asrMinus3ById = new Map(asrMinus3Stations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [408, 571, 572]) {
      const st = asrMinus3ById.get(id);
      if (!st || st.parentStationId !== "asr") {
        errors.push(`Pre-Asr (Asr-3m, showAsrFadila=true) ID ${id}: expected parentStationId 'asr', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    state.showAsrFadila = false;

    state.showIshaOpt = true;
    const ishaMinus3 = new Date(preFajrDayBase.pt.isha.getTime() - 3 * 60000);
    worshipCache.key = "";
    const ishaMinus3Stations = buildWorshipStations(ishaMinus3);
    const ishaMinus3ById = new Map(ishaMinus3Stations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [408, 571, 572]) {
      const st = ishaMinus3ById.get(id);
      if (!st || st.parentStationId !== "isha") {
        errors.push(`Pre-Isha (Isha-3m, showIshaOpt=true) ID ${id}: expected parentStationId 'isha', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    state.showIshaOpt = false;

    // 15. Shared post-prayer deeds transition to Asr (showAsrFadila=true) and Isha (showIshaOpt=true)
    state.showAsrFadila = true;
    state.showIshaOpt = true;
    state.hijri = { year: 1447, month: 9, day: 10 };
    const asrPlus20 = new Date(ctx1400.baseTimes.pt.asr.getTime() + 20 * 60000);
    worshipCache.key = "";
    const asrFadilaStations = buildWorshipStations(asrPlus20);
    const asrFadilaById = new Map(asrFadilaStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [413, 438]) {
      const st = asrFadilaById.get(id);
      if (!st || st.parentStationId !== "asr") {
        errors.push(`showAsrFadila=true at Asr+20m ID ${id}: expected parentStationId 'asr', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    for (const id of [436, 437]) {
      if (asrFadilaById.has(id)) {
        errors.push(`Educational prostration ID ${id} must not be attached to prayer drawers (got ${JSON.stringify(asrFadilaById.get(id)?.parentStationId)})`);
      }
    }
    const ishaPlus20 = new Date(ctx1400.baseTimes.pt.isha.getTime() + 20 * 60000);
    worshipCache.key = "";
    const ishaOptStations = buildWorshipStations(ishaPlus20);
    const ishaOptById = new Map(ishaOptStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [413, 438]) {
      const st = ishaOptById.get(id);
      if (!st || st.parentStationId !== "isha") {
        errors.push(`showIshaOpt=true at Isha+20m ID ${id}: expected parentStationId 'isha', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    state.showAsrFadila = false;
    state.showIshaOpt = false;

    // 16. mafatihTimed stations in buildWorshipStations are sorted active-first
    const nonCoreTimed1400 = stations1400.filter(s => !s.isCore && !s.untimed && s.time && s.endTime);
    let sawNonActive = false;
    for (const st of nonCoreTimed1400) {
      const isAct = t1400 >= st.time && t1400 <= st.endTime;
      if (!isAct) sawNonActive = true;
      else if (sawNonActive) {
        errors.push(`buildWorshipStations mafatihTimed not sorted active-first: active ${st.id} appeared after non-active deed`);
        break;
      }
    }

    // 17. Manual nightPrayer offset shifts core layl station and resolveClassifiedWindow('layl') deeds together (v179)
    const shiftedSettings = {
      ...PrayerTiming.DEFAULT_TIMING_SETTINGS,
      adjustments: { ...(PrayerTiming.DEFAULT_TIMING_SETTINGS.adjustments || {}), nightPrayer: 45 }
    };
    const shiftedBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, t1400, shiftedSettings, { timeZone: BAGHDAD_TZ });
    const shiftedSchedCtx = WorshipSchedule.resolveScheduleTimeContext({
      now: t1400,
      baseTimes: shiftedBase
    });
    const shiftedLaylWin = WorshipSchedule.resolveClassifiedWindow("layl", shiftedSchedCtx);
    const expectedLaylStartMs = shiftedSchedCtx.eveningSunnah.nightPrayer.getTime();
    if (!shiftedLaylWin || shiftedLaylWin.start.getTime() !== expectedLaylStartMs) {
      errors.push(`Manual nightPrayer=+45m must shift resolveClassifiedWindow('layl') start to ${new Date(expectedLaylStartMs).toISOString()}, got ${shiftedLaylWin?.start?.toISOString()}`);
    }

    // 18. Friday evening Dua al-Asharat (ID 52) moves to ghuroob & dual-phase sunrise occasions (207, 257, 258, 259, 261, 262) route to anytimeDeeds during daytime and eve_deeds at night
    const friBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, new Date("2026-12-18T12:00:00Z"), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
    const friPreSunset = new Date(friBase.pt.sunset.getTime() - 10 * 60000);
    state.hijri = { year: 1448, month: 7, day: 8 };
    worshipCache.key = "";
    const friStations = buildWorshipStations(friPreSunset);
    const id52Fri = friStations.find(s => s.rawItem && s.rawItem.id === 52);
    if (!id52Fri || id52Fri.parentStationId !== "ghuroob") {
      errors.push(`Friday sunset-10m Dua al-Asharat (ID 52): expected parentStationId 'ghuroob', got ${JSON.stringify(id52Fri?.parentStationId)}`);
    }
    const dualPhaseSunriseCases = [
      { id: 207, hijri: { year: 1448, month: 5, day: 1 }, dayNoonUtc: "2026-10-12T09:00:00Z", dayNow: new Date("2026-10-12T07:00:00Z") },
      { id: 257, hijri: { year: 1448, month: 7, day: 1 }, dayNoonUtc: "2026-12-11T09:00:00Z", dayNow: new Date("2026-12-11T07:00:00Z") },
      { id: 258, hijri: { year: 1448, month: 7, day: 15 }, dayNoonUtc: "2026-12-25T09:00:00Z", dayNow: new Date("2026-12-25T07:00:00Z") },
      { id: 259, hijri: { year: 1448, month: 8, day: 15 }, dayNoonUtc: "2027-01-23T09:00:00Z", dayNow: new Date("2027-01-23T07:00:00Z") },
      { id: 261, hijri: { year: 1448, month: 10, day: 1 }, dayNoonUtc: "2027-03-09T09:00:00Z", dayNow: new Date("2027-03-09T07:00:00Z") },
      { id: 262, hijri: { year: 1448, month: 12, day: 9 }, dayNoonUtc: "2027-05-15T09:00:00Z", dayNow: new Date("2027-05-15T07:00:00Z") }
    ];
    const dualPhaseEveNow = new Date("2026-07-01T16:30:00Z"); // 19:30 Baghdad (after sunset)
    for (const tc of dualPhaseSunriseCases) {
      state.hijri = { ...tc.hijri };
      worshipCache.key = "";
      const stList = buildWorshipStations(tc.dayNow);
      const entry = stList.find(s => s.rawItem && s.rawItem.id === tc.id);
      if (!entry || !entry.untimed || entry.parentStationId !== "anytime_daily") {
        errors.push(`Dual-phase sunrise occasion ID ${tc.id} during daytime: expected untimed anytime_daily, got untimed=${entry?.untimed} parent=${JSON.stringify(entry?.parentStationId)}`);
      }
      state.hijri = addHijriDays(tc.hijri, -1);
      worshipCache.key = "";
      const eveList = buildWorshipStations(dualPhaseEveNow);
      const eveEntry = eveList.find(s => s.rawItem && s.rawItem.id === tc.id);
      if (!eveEntry || eveEntry.untimed || eveEntry.parentStationId !== "eve_deeds") {
        errors.push(`Dual-phase sunrise occasion ID ${tc.id} on eve: expected timed eve_deeds, got untimed=${eveEntry?.untimed} parent=${JSON.stringify(eveEntry?.parentStationId)}`);
      }
    }

    // 19. showShuruq: true keeps genuine sub-day sunrise deed m-304 standalone_timed, m-9 in shuruq, and dual-phase sunrise..sunset occasions (207, 257, 258, 259, 261, 262) in anytimeDeeds during daytime
    state.showShuruq = true;
    state.showAsrFadila = true;
    const m304Case = { id: 304, hijri: { year: 1448, month: 7, day: 8 }, dayNoonUtc: "2026-12-18T09:00:00Z" };
    {
      const dayBase = PrayerTiming.computePrayerTimes(
        BAGHDAD_COORDS,
        new Date(m304Case.dayNoonUtc),
        PrayerTiming.DEFAULT_TIMING_SETTINGS,
        { timeZone: BAGHDAD_TZ }
      );
      const checkpoints = [
        { label: "shuruq", time: new Date(dayBase.pt.sunrise.getTime() + 30 * 60000) },
        { label: "mid-morning", time: new Date(dayBase.pt.sunrise.getTime() + 120 * 60000) },
        { label: "dhuhr", time: new Date(dayBase.pt.dhuhr.getTime() + 20 * 60000) },
        { label: "asr", time: new Date(dayBase.pt.asr.getTime() + 20 * 60000) }
      ];
      state.hijri = { ...m304Case.hijri };
      for (const cp of checkpoints) {
        worshipCache.key = "";
        const stList = buildWorshipStations(cp.time);
        const entry = stList.find(s => s.rawItem && s.rawItem.id === m304Case.id);
        if (!entry || entry.parentStationId !== "standalone_timed" || !entry.isStandaloneTimed) {
          errors.push(`showShuruq=true ${cp.label} ID ${m304Case.id}: expected 'standalone_timed', got parent=${JSON.stringify(entry?.parentStationId)} standalone=${entry?.isStandaloneTimed}`);
        }
        const filtered = WorshipSchedule.filterWorshipSchedule(
          worshipCache.coreStations,
          worshipCache.groupedMafatih,
          worshipCache.anytimeDeeds
        );
        const morningAttached = worshipCache.groupedMafatih.get("morning_deeds") || [];
        if (morningAttached.some(d => d && d.rawItem && d.rawItem.id === m304Case.id)) {
          errors.push(`showShuruq=true ${cp.label} ID ${m304Case.id}: must not attach to morning_deeds`);
        }
        if (filtered.coreStations.some(st => st && st.id === "morning_deeds")) {
          errors.push(`showShuruq=true ${cp.label} ID ${m304Case.id}: morning_deeds must remain hidden in filterWorshipSchedule`);
        }
      }
    }
    for (const tc of dualPhaseSunriseCases) {
      const dayBase = PrayerTiming.computePrayerTimes(
        BAGHDAD_COORDS,
        new Date(tc.dayNoonUtc),
        PrayerTiming.DEFAULT_TIMING_SETTINGS,
        { timeZone: BAGHDAD_TZ }
      );
      const checkpoints = [
        { label: "shuruq", time: new Date(dayBase.pt.sunrise.getTime() + 30 * 60000) },
        { label: "mid-morning", time: new Date(dayBase.pt.sunrise.getTime() + 120 * 60000) },
        { label: "dhuhr", time: new Date(dayBase.pt.dhuhr.getTime() + 20 * 60000) },
        { label: "asr", time: new Date(dayBase.pt.asr.getTime() + 20 * 60000) }
      ];
      state.hijri = { ...tc.hijri };
      for (const cp of checkpoints) {
        worshipCache.key = "";
        const stList = buildWorshipStations(cp.time);
        const entry = stList.find(s => s.rawItem && s.rawItem.id === tc.id);
        if (!entry || !entry.untimed || entry.parentStationId !== "anytime_daily") {
          errors.push(`showShuruq=true ${cp.label} dual-phase ID ${tc.id}: expected untimed 'anytime_daily', got untimed=${entry?.untimed} parent=${JSON.stringify(entry?.parentStationId)}`);
        }
        const filtered = WorshipSchedule.filterWorshipSchedule(
          worshipCache.coreStations,
          worshipCache.groupedMafatih,
          worshipCache.anytimeDeeds
        );
        const morningAttached = worshipCache.groupedMafatih.get("morning_deeds") || [];
        if (morningAttached.some(d => d && d.rawItem && d.rawItem.id === tc.id)) {
          errors.push(`showShuruq=true ${cp.label} dual-phase ID ${tc.id}: must not attach to morning_deeds`);
        }
        if (filtered.coreStations.some(st => st && st.id === "morning_deeds")) {
          errors.push(`showShuruq=true ${cp.label} dual-phase ID ${tc.id}: morning_deeds must remain hidden in filterWorshipSchedule`);
        }
      }
    }

    // Verify m-9 attaches to 'shuruq' during both pre-Shuruq (sunrise+10m) and active Shuruq (sunrise+20m) when showShuruq=true, and morning_deeds is absent
    const morningShuruqDay = PrayerTiming.computePrayerTimes(
      BAGHDAD_COORDS,
      new Date("2026-06-21T09:00:00Z"),
      PrayerTiming.DEFAULT_TIMING_SETTINGS,
      { timeZone: BAGHDAD_TZ }
    );
    for (const minsAfterSunrise of [10, 20]) {
      const m9ShuruqNow = new Date(morningShuruqDay.pt.sunrise.getTime() + minsAfterSunrise * 60000);
      const ctxM9Shuruq = buildContextForTimestamp(m9ShuruqNow, true);
      if (ctxM9Shuruq.coreStations.some(st => st && st.id === "morning_deeds")) {
        errors.push(`showShuruq=true at sunrise+${minsAfterSunrise}m: morning_deeds must not exist in coreStations`);
      }
      const m9Direct = resolveDeedStationDirect(byId.get(9), ctxM9Shuruq, false, true);
      if (m9Direct.parentStationId !== "shuruq") {
        errors.push(`showShuruq=true direct resolve ID 9 at sunrise+${minsAfterSunrise}m: expected 'shuruq', got ${JSON.stringify(m9Direct.parentStationId)}`);
      }
      state.hijri = { year: 1448, month: 1, day: 6 };
      worshipCache.key = "";
      const m9Stations = buildWorshipStations(m9ShuruqNow);
      const m9Entry = m9Stations.find(s => s.rawItem && s.rawItem.id === 9);
      if (!m9Entry || m9Entry.parentStationId !== "shuruq") {
        errors.push(`showShuruq=true buildWorshipStations ID 9 at sunrise+${minsAfterSunrise}m: expected 'shuruq', got ${JSON.stringify(m9Entry?.parentStationId)}`);
      }
      if ((worshipCache.coreStations || []).some(st => st && st.id === "morning_deeds")) {
        errors.push(`showShuruq=true buildWorshipStations at sunrise+${minsAfterSunrise}m: morning_deeds must not exist in coreStations`);
      }
    }

    // Verify direct resolveParentStationId without options (resolvedWindow/coreStations omitted)
    for (const id of [304, 207]) {
      const item = byId.get(id);
      const directNoOpts = WorshipSchedule.resolveParentStationId(item, "timed", "sunrise", classifyWorshipItem(item), true, false);
      if (directNoOpts !== "standalone_timed") {
        errors.push(`showShuruq=true resolveParentStationId without options ID ${id}: expected 'standalone_timed', got ${JSON.stringify(directNoOpts)}`);
      }
    }
    const classifiedOnlySunriseItem = { id: 9998, title: "ذكر عند الشروق", main: "أذكار الصباح", type: "أذكار" };
    const classifiedOnlyParent = WorshipSchedule.resolveParentStationId(classifiedOnlySunriseItem, "timed", "sunrise", { isTalisman: false, isAntiSihr: false }, true, false);
    if (classifiedOnlyParent !== "shuruq") {
      errors.push(`showShuruq=true classified-only sunrise deed without options: expected 'shuruq', got ${JSON.stringify(classifiedOnlyParent)}`);
    }
    state.showShuruq = false;
    state.showAsrFadila = false;

    // 20. Guard Subh prayer routing & bayn alignment: prayer triggers (#408, #433) stay in subh, while #404, #410, #182 (morning), and the 12 morning deeds route to bayn across fajr+5m, fajr+16m, fajr+25m, and 365-day simulation reports 0 non-prayer deeds in subh
    const MORNING_OFFSET14_IDS = [50, 52, 306, 447, 448, 549, 551, 552, 553, 554, 556, 557];
    state.hijri = { year: 1448, month: 12, day: 5 };
    worshipCache.key = "";
    const stationsFajr5DhuHijjah = buildWorshipStations(fajrPlus5);
    const entryFajr5DhuHijjahById = new Map(stationsFajr5DhuHijjah.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    worshipCache.key = "";
    const stationsFajr16DhuHijjah = buildWorshipStations(fajrPlus16);
    const entryFajr16DhuHijjahById = new Map(stationsFajr16DhuHijjah.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    worshipCache.key = "";
    const stationsAfterBayn = buildWorshipStations(afterBayn);
    const entryAfterBaynById = new Map(stationsAfterBayn.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const slice of [
      { label: "fajr+5m (12-5)", map: entryFajr5DhuHijjahById, has182: true },
      { label: "fajr+16m (12-5)", map: entryFajr16DhuHijjahById, has182: true },
      { label: "afterBayn (fajr+25m)", map: entryAfterBaynById, has182: true },
      { label: "14:00 daytime", map: entry1400ById, has182: false }
    ]) {
      const st433 = slice.map.get(433);
      if (!st433 || st433.parentStationId !== "subh" || st433.rawItem?.execution_window?.trigger_position !== "after") {
        errors.push(`Fajr routing ${slice.label} ID 433: expected parentStationId 'subh' with trigger_position 'after', got parent=${JSON.stringify(st433?.parentStationId)} pos=${JSON.stringify(st433?.rawItem?.execution_window?.trigger_position)}`);
      }
      const st404 = slice.map.get(404);
      if (!st404 || st404.parentStationId !== "bayn") {
        errors.push(`Fajr routing ${slice.label} ID 404: expected parentStationId 'bayn', got parent=${JSON.stringify(st404?.parentStationId)}`);
      }
      const st410 = slice.map.get(410);
      if (!st410 || st410.parentStationId !== "bayn") {
        errors.push(`Fajr routing ${slice.label} ID 410: expected parentStationId 'bayn', got parent=${JSON.stringify(st410?.parentStationId)}`);
      }
      if (slice.has182) {
        const st182 = slice.map.get(182);
        if (!st182 || st182.parentStationId !== "bayn") {
          errors.push(`Fajr routing ${slice.label} ID 182: expected parentStationId 'bayn', got parent=${JSON.stringify(st182?.parentStationId)}`);
        }
        for (const morningId of MORNING_OFFSET14_IDS) {
          const stMorning = slice.map.get(morningId);
          if (!stMorning || stMorning.parentStationId !== "bayn") {
            errors.push(`Fajr routing ${slice.label} morning ID ${morningId}: expected parentStationId 'bayn', got ${JSON.stringify(stMorning?.parentStationId)}`);
          }
        }
      }
    }
    const st408Fajr5 = entryFajr5DhuHijjahById.get(408);
    if (!st408Fajr5 || st408Fajr5.parentStationId !== "subh") {
      errors.push(`Fajr routing fajr+5m ID 408: expected parentStationId 'subh', got ${JSON.stringify(st408Fajr5?.parentStationId)}`);
    }
    for (const morningDuaId of [52, 447]) {
      const item = byId.get(morningDuaId);
      const directFajrParent = WorshipSchedule.resolveParentStationId(item, "timed", "fajr", classifyWorshipItem(item), false, false);
      if (directFajrParent !== "bayn") {
        errors.push(`Fajr routing direct resolveParentStationId ID ${morningDuaId}: expected 'bayn', got ${JSON.stringify(directFajrParent)}`);
      }
    }
    const st52At1905 = entry1905ById.get(52);
    const st447At1905 = entry1905ById.get(447);
    if (!st52At1905 || st52At1905.parentStationId !== "ghuroob") {
      errors.push(`Evening Ghuroob (19:05) ID 52: expected parentStationId 'ghuroob', got ${JSON.stringify(st52At1905?.parentStationId)}`);
    }
    if (!st447At1905 || st447At1905.parentStationId !== "ghuroob") {
      errors.push(`Evening Ghuroob (19:05) ID 447: expected parentStationId 'ghuroob', got ${JSON.stringify(st447At1905?.parentStationId)}`);
    }

    // 21. 365-day simulation: zero non-prayer deeds in subh across fajr+5m, fajr+16m, fajr+25m
    const simStart = new Date("2026-06-17T09:00:00Z");
    let simHijri = { year: 1448, month: 1, day: 1 };
    let nonPrayerSubhLeaks = 0;
    const leakSamples = [];
    for (let dayIdx = 0; dayIdx < 365; dayIdx++) {
      const dayUtc = new Date(simStart.getTime() + dayIdx * 86400000);
      const dayPt = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, dayUtc, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ }).pt;
      state.hijri = { ...simHijri };
      for (const offsetMins of [5, 16, 25]) {
        const sliceTime = new Date(dayPt.fajr.getTime() + offsetMins * 60000);
        worshipCache.key = "";
        buildWorshipStations(sliceTime);
        const subhDeeds = worshipCache.groupedMafatih.get("subh") || [];
        for (const deed of subhDeeds) {
          const ew = deed.rawItem && deed.rawItem.execution_window;
          const hasFajrTrig = Boolean(ew && Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.includes("fajr"));
          const isExplicitTaqib = WorshipSchedule.normArSafe(deed.name || "").includes("تعقيب صلاه الصبح");
          if (!hasFajrTrig && !isExplicitTaqib) {
            nonPrayerSubhLeaks++;
            if (leakSamples.length < 5) {
              leakSamples.push(`day ${dayIdx} (${simHijri.month}-${simHijri.day}) fajr+${offsetMins}m ID ${deed.rawItem?.id}`);
            }
          }
        }
      }
      simHijri = addHijriDays(simHijri, 1);
    }
    if (nonPrayerSubhLeaks > 0) {
      errors.push(`365-day Subh simulation found ${nonPrayerSubhLeaks} non-prayer deed leaks into subh (samples: ${leakSamples.join(", ")})`);
    }

    // 22. Friday Dua al-Simat (ID 53) stays attached to ghuroob (never nafila_asr) and visible across -65m..-5m before sunset under DEFAULT_TIMER_FILTERS and nawafil: true
    const simatFriBase = PrayerTiming.computePrayerTimes(
      BAGHDAD_COORDS,
      new Date("2026-01-02T12:00:00Z"),
      PrayerTiming.DEFAULT_TIMING_SETTINGS,
      { timeZone: BAGHDAD_TZ }
    );
    state.hijri = { year: 1447, month: 7, day: 12 };
    const simatFilterCases = [
      { label: "DEFAULT_TIMER_FILTERS", filters: WorshipSchedule.DEFAULT_TIMER_FILTERS },
      { label: "nawafil=true", filters: { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nawafil: true } }
    ];
    for (const offsetMins of [-65, -55, -45, -30, -20, -14, -5]) {
      const sliceTime = new Date(simatFriBase.pt.sunset.getTime() + offsetMins * 60000);
      worshipCache.key = "";
      const friSliceStations = buildWorshipStations(sliceTime);
      const id53 = friSliceStations.find(s => s.rawItem && s.rawItem.id === 53);
      if (!id53 || id53.parentStationId !== "ghuroob") {
        errors.push(`Friday Dua al-Simat (ID 53) at sunset${offsetMins}m: expected parentStationId 'ghuroob', got ${JSON.stringify(id53?.parentStationId)}`);
      }
      const nafilaAsrRaw = worshipCache.groupedMafatih.get("nafila_asr") || [];
      if (nafilaAsrRaw.some(d => d && d.rawItem && d.rawItem.id === 53)) {
        errors.push(`Friday Dua al-Simat (ID 53) at sunset${offsetMins}m: must never map to 'nafila_asr'`);
      }
      for (const fc of simatFilterCases) {
        const filtered = WorshipSchedule.filterWorshipSchedule(
          worshipCache.coreStations || [],
          worshipCache.groupedMafatih || null,
          worshipCache.anytimeDeeds || [],
          fc.filters
        );
        const ghuroobVisible = filtered.coreStations.some(st => st && st.id === "ghuroob");
        const ghuroobDeeds = filtered.groupedMafatih.get("ghuroob") || [];
        const has53InGhuroob = ghuroobDeeds.some(d => d && d.rawItem && d.rawItem.id === 53);
        const nafilaAsrFiltered = filtered.groupedMafatih.get("nafila_asr") || [];
        const has53InNafilaAsr = nafilaAsrFiltered.some(d => d && d.rawItem && d.rawItem.id === 53);
        if (!ghuroobVisible || !has53InGhuroob) {
          errors.push(`Friday Dua al-Simat (ID 53) at sunset${offsetMins}m (${fc.label}): expected visible in 'ghuroob' (ghuroobVisible=${ghuroobVisible}, has53InGhuroob=${has53InGhuroob})`);
        }
        if (has53InNafilaAsr) {
          errors.push(`Friday Dua al-Simat (ID 53) at sunset${offsetMins}m (${fc.label}): must not appear under 'nafila_asr'`);
        }
      }
    }

    // 23. Split worshipCache: flipping showShuruq/showAsrFadila/showIshaOpt reuses dailyBase (0 lookupDayBucketIds calls) with exact parity to cold runs across all 8 toggle combinations
    const toMsOrNull = d => (d instanceof Date && !Number.isNaN(d.getTime()) ? d.getTime() : null);
    const snapshotProjection = (stations) => {
      const groupedEntries = Array.from((worshipCache.groupedMafatih || new Map()).entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([stId, list]) => [
          stId,
          list.map(d => `${d.id}@${toMsOrNull(d.time)}:${toMsOrNull(d.endTime)}`)
        ]);
      return JSON.stringify({
        key: worshipCache.key,
        validFromMs: worshipCache.validFromMs,
        nextTransitionMs: worshipCache.nextTransitionMs,
        coreStations: (worshipCache.coreStations || []).map(st => ({
          id: st.id,
          name: st.name,
          time: toMsOrNull(st.time),
          endTime: toMsOrNull(st.endTime),
          fadilaEnd: toMsOrNull(st.fadilaEnd)
        })),
        stations: stations.map(st => ({
          id: st.id,
          parentStationId: st.parentStationId ?? null,
          isStandaloneTimed: Boolean(st.isStandaloneTimed),
          untimed: Boolean(st.untimed),
          scheduleAnchor: st.scheduleAnchor ?? null,
          time: toMsOrNull(st.time),
          endTime: toMsOrNull(st.endTime)
        })),
        groupedMafatih: groupedEntries,
        standaloneTimedDeeds: (worshipCache.standaloneTimedDeeds || []).map(d => `${d.id}@${toMsOrNull(d.time)}:${toMsOrNull(d.endTime)}`),
        anytimeDeeds: (worshipCache.anytimeDeeds || []).map(d => d.id),
        alertSpecials: worshipCache.alertSpecials || null
      });
    };

    const toggleCombos = [];
    for (const showShuruq of [false, true]) {
      for (const showAsrFadila of [false, true]) {
        for (const showIshaOpt of [false, true]) {
          toggleCombos.push({ showShuruq, showAsrFadila, showIshaOpt });
        }
      }
    }

    const parityDayBase = PrayerTiming.computePrayerTimes(
      BAGHDAD_COORDS,
      new Date("2026-12-18T09:00:00Z"),
      PrayerTiming.DEFAULT_TIMING_SETTINGS,
      { timeZone: BAGHDAD_TZ }
    );
    const paritySlices = [
      { label: "shuruq+20m", now: new Date(parityDayBase.pt.sunrise.getTime() + 20 * 60000), hijri: { year: 1448, month: 7, day: 8 } },
      { label: "asr-10m", now: new Date(parityDayBase.pt.asr.getTime() - 10 * 60000), hijri: { year: 1448, month: 7, day: 8 } },
      { label: "asr+20m", now: new Date(parityDayBase.pt.asr.getTime() + 20 * 60000), hijri: { year: 1448, month: 7, day: 8 } },
      { label: "isha+20m", now: new Date(parityDayBase.pt.isha.getTime() + 20 * 60000), hijri: { year: 1448, month: 7, day: 8 } }
    ];

    const origLookupDayBucketIds = WorshipSchedule.lookupDayBucketIds;
    try {
      for (const slice of paritySlices) {
        state.hijri = { ...slice.hijri };
        const coldSnapshots = new Map();
        for (let ci = 0; ci < toggleCombos.length; ci++) {
          const combo = toggleCombos[ci];
          state.showShuruq = combo.showShuruq;
          state.showAsrFadila = combo.showAsrFadila;
          state.showIshaOpt = combo.showIshaOpt;
          coreHooks.invalidateWorshipCache();
          if (worshipCache.dailyBase !== null || worshipCache.dailyBaseKey !== null) {
            errors.push(`Split cache ${slice.label}: invalidateWorshipCache must clear dailyBase and dailyBaseKey`);
          }
          const coldStations = buildWorshipStations(slice.now);
          coldSnapshots.set(ci, snapshotProjection(coldStations));
        }

        let lookupCalls = 0;
        WorshipSchedule.lookupDayBucketIds = function (...args) {
          lookupCalls++;
          return origLookupDayBucketIds.apply(this, args);
        };

        // Cold seed on combo 0
        state.showShuruq = toggleCombos[0].showShuruq;
        state.showAsrFadila = toggleCombos[0].showAsrFadila;
        state.showIshaOpt = toggleCombos[0].showIshaOpt;
        coreHooks.invalidateWorshipCache();
        buildWorshipStations(slice.now);
        const seededDailyBase = worshipCache.dailyBase;
        const seededDailyBaseKey = worshipCache.dailyBaseKey;
        if (!seededDailyBase || lookupCalls === 0) {
          errors.push(`Split cache ${slice.label}: initial cold build should populate dailyBase via lookupDayBucketIds (calls=${lookupCalls})`);
        }

        // Warm projections across combos 1..7 and back to 0
        lookupCalls = 0;
        const warmOrder = [1, 2, 3, 4, 5, 6, 7, 0];
        for (const ci of warmOrder) {
          const combo = toggleCombos[ci];
          state.showShuruq = combo.showShuruq;
          state.showAsrFadila = combo.showAsrFadila;
          state.showIshaOpt = combo.showIshaOpt;
          if (isWorshipCacheValid(slice.now)) {
            errors.push(`Split cache ${slice.label} combo ${ci}: isWorshipCacheValid must be false after toggle change`);
          }
          const revBeforeFlip = worshipCache.revision;
          const warmStations = buildWorshipStations(slice.now);
          if (worshipCache.revision !== revBeforeFlip + 1) {
            errors.push(`Split cache ${slice.label} combo ${ci}: revision must increment on toggle projection (${revBeforeFlip} -> ${worshipCache.revision})`);
          }
          if (!isWorshipCacheValid(slice.now)) {
            errors.push(`Split cache ${slice.label} combo ${ci}: isWorshipCacheValid must be true immediately after toggle projection`);
          }
          if (lookupCalls !== 0) {
            errors.push(`Split cache ${slice.label} combo ${ci}: toggle flip must reuse dailyBase without calling lookupDayBucketIds (got ${lookupCalls} calls)`);
            lookupCalls = 0;
          }
          if (worshipCache.dailyBase !== seededDailyBase || worshipCache.dailyBaseKey !== seededDailyBaseKey) {
            errors.push(`Split cache ${slice.label} combo ${ci}: dailyBase reference/key must remain reused across display toggle flips`);
          }
          const warmSnap = snapshotProjection(warmStations);
          const coldSnap = coldSnapshots.get(ci);
          if (warmSnap !== coldSnap) {
            errors.push(`Split cache ${slice.label} combo ${ci} (${JSON.stringify(combo)}): warm projection diverged from cold buildWorshipStations`);
          }
        }

        // Clearing worshipCache.key forces a fresh projection while still reusing dailyBase when base inputs are unchanged
        const revBeforeKeyClear = worshipCache.revision;
        worshipCache.key = "";
        lookupCalls = 0;
        buildWorshipStations(slice.now);
        if (worshipCache.revision !== revBeforeKeyClear + 1) {
          errors.push(`Split cache ${slice.label}: clearing worshipCache.key must force fresh projection and increment revision`);
        }
        if (lookupCalls !== 0 || worshipCache.dailyBase !== seededDailyBase) {
          errors.push(`Split cache ${slice.label}: clearing worshipCache.key without base input changes should still reuse dailyBase`);
        }
        // Changing a base input (Hijri date) must invalidate dailyBase even without invalidateWorshipCache()
        state.hijri = addHijriDays(slice.hijri, 1);
        buildWorshipStations(slice.now);
        if (lookupCalls === 0 || worshipCache.dailyBase === seededDailyBase) {
          errors.push(`Split cache ${slice.label}: changing state.hijri must rebuild dailyBase`);
        }

        WorshipSchedule.lookupDayBucketIds = origLookupDayBucketIds;
      }
    } finally {
      WorshipSchedule.lookupDayBucketIds = origLookupDayBucketIds;
      state.showShuruq = false;
      state.showAsrFadila = false;
      state.showIshaOpt = false;
    }

    // 24. Unconditional daily-base phase expiry boundaries (Iftar grace, twilight, midnight catchup) & backward clock jump invalidation
    const prevCalcSettings = state.calcSettings;
    const prevHijri = state.hijri;
    try {
      const IFTAR_GRACE_MS = 20 * 60000;
      const sunEveningProbe = new Date("2026-05-03T18:00:00Z"); // Sunday evening in Baghdad -> Monday fast
      const iftarScenarios = [
        {
          label: "default",
          settings: PrayerTiming.DEFAULT_TIMING_SETTINGS
        },
        {
          label: "isha-35m",
          settings: {
            ...PrayerTiming.DEFAULT_TIMING_SETTINGS,
            adjustments: { ...PrayerTiming.DEFAULT_TIMING_SETTINGS.adjustments, isha: -35 }
          }
        }
      ];

      for (const sc of iftarScenarios) {
        state.calcSettings = sc.settings;
        state.hijri = null;
        coreHooks.invalidateWorshipCache();

        const dayBase = PrayerTiming.computePrayerTimes(
          BAGHDAD_COORDS,
          sunEveningProbe,
          sc.settings,
          { timeZone: BAGHDAD_TZ }
        );
        const sunsetMs = dayBase.pt.sunset.getTime();
        const maghribMs = dayBase.pt.maghrib.getTime();

        // 24a: Inside 20-minute Iftar grace on a non-fasting evening before a fasting Monday
        const inGrace = new Date(maghribMs + 5 * 60000);
        const graceEndPlus1 = new Date(maghribMs + IFTAR_GRACE_MS + 1);
        const postGrace = new Date(maghribMs + 25 * 60000);

        const stInGrace = buildWorshipStations(inGrace);
        const hasFastingInGrace = stInGrace.some(s => s.id === "imsak" || s.id === "iftar");
        if (hasFastingInGrace) {
          errors.push(`Iftar grace (${sc.label}): non-fasting Sunday evening inside grace must not show Monday fasting stations yet`);
        }
        if (!(worshipCache.nextTransitionMs <= maghribMs + IFTAR_GRACE_MS + 1)) {
          errors.push(`Iftar grace (${sc.label}): nextTransitionMs must be clamped <= maghrib+20m+1ms (got ${worshipCache.nextTransitionMs}, expected <= ${maghribMs + IFTAR_GRACE_MS + 1})`);
        }
        if (isWorshipCacheValid(graceEndPlus1)) {
          errors.push(`Iftar grace (${sc.label}): isWorshipCacheValid must become false at maghrib+20m+1ms`);
        }
        if (getWorshipCacheKey(inGrace) === getWorshipCacheKey(graceEndPlus1)) {
          errors.push(`Iftar grace (${sc.label}): getWorshipCacheKey must change across Iftar grace expiry`);
        }
        const stAfterGrace = buildWorshipStations(graceEndPlus1);
        const hasMondayImsak = stAfterGrace.some(s => s.id === "imsak");
        const hasMondayIftar = stAfterGrace.some(s => s.id === "iftar");
        if (!hasMondayImsak || !hasMondayIftar) {
          errors.push(`Iftar grace (${sc.label}): buildWorshipStations after grace expiry must surface Monday imsak & iftar stations`);
        }

        // Backward clock jump from post-grace back into Iftar grace must invalidate via validFromMs and key
        buildWorshipStations(postGrace);
        if (!(worshipCache.validFromMs >= maghribMs + IFTAR_GRACE_MS + 1)) {
          errors.push(`Iftar grace (${sc.label}): post-grace validFromMs must be >= maghrib+20m+1ms (got ${worshipCache.validFromMs})`);
        }
        if (isWorshipCacheValid(inGrace)) {
          errors.push(`Iftar grace (${sc.label}): backward clock jump into Iftar grace must invalidate worshipCache`);
        }

        // 24b: Sunset-to-Maghrib twilight expiry and backward clock jump
        const inTwilight = new Date(sunsetMs + Math.floor((maghribMs - sunsetMs) / 2));
        const afterMaghrib1ms = new Date(maghribMs + 1);
        coreHooks.invalidateWorshipCache();
        buildWorshipStations(inTwilight);
        if (!(worshipCache.nextTransitionMs <= maghribMs + 1)) {
          errors.push(`Twilight (${sc.label}): nextTransitionMs must be clamped <= maghrib+1ms (got ${worshipCache.nextTransitionMs})`);
        }
        if (isWorshipCacheValid(afterMaghrib1ms)) {
          errors.push(`Twilight (${sc.label}): isWorshipCacheValid must become false at maghrib+1ms`);
        }
        if (getWorshipCacheKey(inTwilight) === getWorshipCacheKey(afterMaghrib1ms)) {
          errors.push(`Twilight (${sc.label}): getWorshipCacheKey must change across sunset-to-Maghrib twilight expiry`);
        }
        buildWorshipStations(inGrace);
        if (!(worshipCache.validFromMs >= maghribMs + 1)) {
          errors.push(`Twilight (${sc.label}): post-Maghrib validFromMs must be >= maghrib+1ms (got ${worshipCache.validFromMs})`);
        }
        if (isWorshipCacheValid(inTwilight)) {
          errors.push(`Twilight (${sc.label}): backward clock jump into twilight must invalidate worshipCache`);
        }
      }

      // 24c: Pre-Fajr midnight catchup expiry invalidates both cache key and validity window
      const prevCoords = state.coords;
      const prevTz = state.cityTimeZone;
      try {
        const madridCoords = { lat: 40.4168, lng: -3.7038 };
        const madridTz = "Europe/Madrid";
        state.coords = madridCoords;
        state.cityTimeZone = madridTz;
        state.calcSettings = PrayerTiming.DEFAULT_TIMING_SETTINGS;
        state.hijri = null;
        coreHooks.invalidateWorshipCache();
        const preFajrProbe = new Date("2026-06-21T01:00:00Z"); // 03:00 Madrid (pre-Fajr; astronomical midnight ~01:22 local)
        const preFajrBase = PrayerTiming.computePrayerTimes(
          madridCoords,
          preFajrProbe,
          PrayerTiming.DEFAULT_TIMING_SETTINGS,
          { timeZone: madridTz }
        );
        const prevEveningBase = PrayerTiming.computePrayerTimes(
          madridCoords,
          PrayerTiming.shiftCalendarDate(preFajrProbe, -1, madridTz),
          PrayerTiming.DEFAULT_TIMING_SETTINGS,
          { timeZone: madridTz }
        );
        const ongoingMid = PrayerTiming.computeNightBoundaries(prevEveningBase.pt.sunset, preFajrBase.pt.fajr).middleOfTheNight;
        const inMidCatchup = new Date(ongoingMid.getTime() + 60000);
        const afterMidCatchup = new Date(ongoingMid.getTime() + ALERT_CATCHUP_MS + 1);
        buildWorshipStations(inMidCatchup);
        if (!(worshipCache.nextTransitionMs <= ongoingMid.getTime() + ALERT_CATCHUP_MS + 1)) {
          errors.push(`Midnight catchup: nextTransitionMs must be clamped <= midnight+ALERT_CATCHUP_MS+1 (got ${worshipCache.nextTransitionMs})`);
        }
        if (isWorshipCacheValid(afterMidCatchup)) {
          errors.push("Midnight catchup: isWorshipCacheValid must become false at midnight+ALERT_CATCHUP_MS+1");
        }
        if (getWorshipCacheKey(inMidCatchup) === getWorshipCacheKey(afterMidCatchup)) {
          errors.push("Midnight catchup: getWorshipCacheKey must change across midnight catchup expiry");
        }

        // 24d: Post-midnight Maghrib & Iftar grace retention across Anchorage, Reykjavik, and Vigo (+260m Maghrib offset)
        const prevLocation = state.location;
        const prevAlertPrefs = state.alertPrefs;
        const prevTimerFilters = state.timerFilters;
        const prevBuckets = state.hijriDayBuckets;
        const prevSchedule = state.calendarSchedule;
        try {
          state.alertPrefs = {
            enabled: true,
            preAlertMinutes: 10,
            fajr: true,
            shuruq: false,
            dhuhr: true,
            asr: false,
            maghrib: true,
            isha: false,
            imsak: true,
            iftar: true,
            midnight: false,
            nightPrayer: false,
            extraStations: false,
            hijriOccasions: false
          };
          state.timerFilters = {
            ...WorshipSchedule.DEFAULT_TIMER_FILTERS,
            fastObligatory: true,
            fastRecommended: true
          };

          const postMidnightCases = [
            {
              label: "Anchorage (summer post-midnight Maghrib)",
              coords: { lat: 61.2181, lng: -149.9003 },
              tz: "America/Anchorage",
              settings: PrayerTiming.DEFAULT_TIMING_SETTINGS,
              preMidnightProbe: new Date("2026-06-23T07:59:00Z"), // 23:59 AKDT on Mon 2026-06-22 (after sunset, before midnight)
              postMidnightProbe: new Date("2026-06-23T08:01:00Z"), // 00:01 AKDT on Tue 2026-06-23 (pre-Fajr, before Maghrib)
              expectedDayDKey: "2026-06-22",
              expectNextDayFasting: true // 2026-06-23 is 8 Muharram 1448 (recommended fast)
            },
            {
              label: "Reykjavik (post-midnight sunset & Maghrib)",
              coords: { lat: 64.1466, lng: -21.9426 },
              tz: "Atlantic/Reykjavik",
              settings: PrayerTiming.DEFAULT_TIMING_SETTINGS,
              preSunsetProbe: new Date("2026-06-23T00:02:00Z"), // 00:02 GMT (isBeforePrevSunset: still Day D daytime)
              postMidnightProbe: new Date("2026-06-23T00:05:00Z"), // 00:05 GMT (after prevSunset, before prevMaghrib)
              expectedDayDKey: "2026-06-22",
              expectNextDayFasting: true // 2026-06-23 is 8 Muharram 1448 (recommended fast)
            },
            {
              label: "Vigo (Ramadan with +260m manual Maghrib offset)",
              coords: { lat: 42.2406, lng: -8.7207 },
              tz: "Europe/Madrid",
              settings: {
                ...PrayerTiming.DEFAULT_TIMING_SETTINGS,
                adjustments: { ...PrayerTiming.DEFAULT_TIMING_SETTINGS.adjustments, maghrib: 260 }
              },
              preMidnightProbe: new Date("2026-03-07T22:55:00Z"), // 23:55 CET on Sat 2026-03-07
              postMidnightProbe: new Date("2026-03-07T23:06:00Z"), // 00:06 CET on Sun 2026-03-08 (before Day D Maghrib 00:11 CET)
              expectedDayDKey: "2026-03-07",
              expectNextDayFasting: true
            }
          ];

          for (const tc of postMidnightCases) {
            state.coords = tc.coords;
            state.cityTimeZone = tc.tz;
            state.location = { ...(prevLocation || {}), lat: tc.coords.lat, lng: tc.coords.lng, tz: tc.tz };
            state.calcSettings = tc.settings;
            state.hijri = null;
            state.hijriDayBuckets = prevBuckets;
            state.calendarSchedule = prevSchedule;
            coreHooks.invalidateWorshipCache();

            const prevDayTimes = PrayerTiming.computePrayerTimes(
              tc.coords,
              PrayerTiming.shiftCalendarDate(tc.postMidnightProbe, -1, tc.tz),
              tc.settings,
              { timeZone: tc.tz }
            );
            const prevMaghribMs = prevDayTimes.pt.maghrib.getTime();
            const inGracePostMaghrib = new Date(prevMaghribMs + 5 * 60000);
            const afterMaghrib1ms = new Date(prevMaghribMs + 1);
            const graceEndPlus1 = new Date(prevMaghribMs + IFTAR_GRACE_MS + 1);

            // 1. Post-midnight twilight: Day D Iftar station retained (no premature jump to Day D+1)
            const stTwilight = buildWorshipStations(tc.postMidnightProbe);
            const iftarTwilight = stTwilight.find(s => s.id === "iftar");
            const imsakTwilight = stTwilight.find(s => s.id === "imsak");
            if (!iftarTwilight || iftarTwilight.time.getTime() !== prevMaghribMs) {
              errors.push(`Post-midnight ${tc.label}: Day D iftar station must stay active at ${tc.postMidnightProbe.toISOString()} (expected ${new Date(prevMaghribMs).toISOString()}, got ${iftarTwilight?.time?.toISOString() ?? "missing"})`);
            }
            if (imsakTwilight) {
              errors.push(`Post-midnight ${tc.label}: next-day imsak must not appear during Day D post-midnight twilight`);
            }
            if (iftarTwilight && TzDate.getCivilDateKey(iftarTwilight.dayAnchor, tc.tz) !== tc.expectedDayDKey) {
              errors.push(`Post-midnight ${tc.label}: iftar dayAnchor must remain Day D (${tc.expectedDayDKey}), got ${TzDate.getCivilDateKey(iftarTwilight.dayAnchor, tc.tz)}`);
            }

            // 2. Cache transition boundaries at eveningMaghribDate + 1ms and eveningMaghribDate + IFTAR_GRACE_MS + 1ms
            if (!(worshipCache.nextTransitionMs <= prevMaghribMs + 1)) {
              errors.push(`Post-midnight ${tc.label}: twilight nextTransitionMs must be <= maghrib+1ms (got ${worshipCache.nextTransitionMs}, expected <= ${prevMaghribMs + 1})`);
            }
            if (isWorshipCacheValid(afterMaghrib1ms)) {
              errors.push(`Post-midnight ${tc.label}: isWorshipCacheValid must become false at maghrib+1ms`);
            }
            if (getWorshipCacheKey(tc.postMidnightProbe) === getWorshipCacheKey(afterMaghrib1ms)) {
              errors.push(`Post-midnight ${tc.label}: getWorshipCacheKey must change across post-midnight twilight expiry`);
            }

            // 3. Day D Iftar alert tag continuity in buildAlertStations & buildSwSchedulePayload
            const postAlerts = buildAlertStations(tc.postMidnightProbe, worshipCache.coreStations);
            const postIftarAlert = postAlerts.find(a => a.id === "iftar" && !a.isPreAlert);
            if (!postIftarAlert || postIftarAlert.time.getTime() !== prevMaghribMs) {
              errors.push(`Post-midnight ${tc.label}: buildAlertStations must keep Day D iftar alert across civil midnight`);
            }
            const postSw = buildSwSchedulePayload(tc.postMidnightProbe, worshipCache.coreStations, postAlerts);
            const postSwIftar = postSw?.stations?.find(s => s.id === "iftar" && !s.isPreAlert);
            if (!postSwIftar || postSwIftar.tag !== `${tc.expectedDayDKey}-iftar`) {
              errors.push(`Post-midnight ${tc.label}: SW payload iftar tag must remain ${tc.expectedDayDKey}-iftar, got ${postSwIftar?.tag ?? "missing"}`);
            }
            if (tc.preMidnightProbe) {
              coreHooks.invalidateWorshipCache();
              buildWorshipStations(tc.preMidnightProbe);
              const preAlerts = buildAlertStations(tc.preMidnightProbe, worshipCache.coreStations);
              const preSw = buildSwSchedulePayload(tc.preMidnightProbe, worshipCache.coreStations, preAlerts);
              const preSwIftar = preSw?.stations?.find(s => s.id === "iftar" && !s.isPreAlert);
              if (!preSwIftar || preSwIftar.tag !== postSwIftar?.tag) {
                errors.push(`Post-midnight ${tc.label}: SW iftar tag must stay identical across civil midnight (${preSwIftar?.tag} vs ${postSwIftar?.tag})`);
              }
            }

            // 4. Inside post-midnight Iftar grace (after Maghrib, before Maghrib+20m)
            coreHooks.invalidateWorshipCache();
            const stInGrace = buildWorshipStations(inGracePostMaghrib);
            const iftarInGrace = stInGrace.find(s => s.id === "iftar");
            if (!iftarInGrace || iftarInGrace.time.getTime() !== prevMaghribMs) {
              errors.push(`Post-midnight ${tc.label}: Day D iftar station must remain active during 20m Iftar grace`);
            }
            if (!(worshipCache.nextTransitionMs <= prevMaghribMs + IFTAR_GRACE_MS + 1)) {
              errors.push(`Post-midnight ${tc.label}: grace nextTransitionMs must be <= maghrib+20m+1ms (got ${worshipCache.nextTransitionMs})`);
            }
            if (isWorshipCacheValid(graceEndPlus1)) {
              errors.push(`Post-midnight ${tc.label}: isWorshipCacheValid must become false at maghrib+20m+1ms`);
            }
            if (getWorshipCacheKey(inGracePostMaghrib) === getWorshipCacheKey(graceEndPlus1)) {
              errors.push(`Post-midnight ${tc.label}: getWorshipCacheKey must change across Iftar grace expiry`);
            }

            // 5. After Iftar grace expires, Day D Iftar is cleared (and Day D+1 fasting starts if Day D+1 is a fasting day)
            const stAfterGrace = buildWorshipStations(graceEndPlus1);
            const iftarAfterGrace = stAfterGrace.find(s => s.id === "iftar");
            if (tc.expectNextDayFasting) {
              if (!iftarAfterGrace || iftarAfterGrace.time.getTime() === prevMaghribMs) {
                errors.push(`Post-midnight ${tc.label}: after grace expiry, iftar must advance to Day D+1`);
              }
              if (!stAfterGrace.some(s => s.id === "imsak")) {
                errors.push(`Post-midnight ${tc.label}: after grace expiry, Day D+1 imsak must appear`);
              }
            } else if (iftarAfterGrace) {
              errors.push(`Post-midnight ${tc.label}: after grace expiry on non-fasting Day D+1, Day D iftar must clear`);
            }

            // 6. Verify isBeforePrevSunset (Reykjavik 00:02 GMT) stays in Day D daytime and does not trigger twilight/grace
            if (tc.preSunsetProbe) {
              coreHooks.invalidateWorshipCache();
              const stPreSunset = buildWorshipStations(tc.preSunsetProbe);
              if (!stPreSunset.some(s => s.id === "iftar" && s.time.getTime() === prevMaghribMs)) {
                errors.push(`Post-midnight ${tc.label}: isBeforePrevSunset must remain on Day D daytime schedule with Day D iftar`);
              }
              if (worshipCache.dailyBase?.eveningMaghribDate !== null) {
                errors.push(`Post-midnight ${tc.label}: isBeforePrevSunset must keep eveningMaghribDate=null (excluded from isNocturnalPhase)`);
              }
            }
          }

          // 7. Post-midnight twilight Day D occasion deed lookup (ID 182 on 9 Dhu al-Hijjah -> activeOccHijri 10 Dhu al-Hijjah)
          //    and consolidated prevCivil passed consistently to both lookupDayBucketIds and dayRuleMatcherFn
          state.coords = { lat: 64.1466, lng: -21.9426 };
          state.cityTimeZone = "Atlantic/Reykjavik";
          state.location = { ...(prevLocation || {}), lat: 64.1466, lng: -21.9426, tz: "Atlantic/Reykjavik" };
          state.calcSettings = PrayerTiming.DEFAULT_TIMING_SETTINGS;
          state.hijri = { year: 1447, month: 12, day: 10 }; // Eid al-Adha eve -> Day D was 9 Dhu al-Hijjah (Arafah)
          const reykjavikTwilight = new Date("2026-06-23T00:05:00Z");
          const reykjavikPrev = PrayerTiming.computePrayerTimes(
            state.coords,
            PrayerTiming.shiftCalendarDate(reykjavikTwilight, -1, state.cityTimeZone),
            state.calcSettings,
            { timeZone: state.cityTimeZone }
          );
          const reykjavikAfterMaghrib = new Date(reykjavikPrev.pt.maghrib.getTime() + 1);

          // Bucketed mode: verify ID 182 present during post-midnight twilight, absent after Maghrib, and prevCivil = 6-22
          const origLookup = WorshipSchedule.lookupDayBucketIds;
          const capturedTwilightCalls = [];
          WorshipSchedule.lookupDayBucketIds = function (...args) {
            capturedTwilightCalls.push(args);
            return origLookup.apply(this, args);
          };
          try {
            state.hijriDayBuckets = prevBuckets;
            state.calendarSchedule = prevSchedule;
            coreHooks.invalidateWorshipCache();
            const twBucketed = buildWorshipStations(reykjavikTwilight);
            const has182Bucketed = twBucketed.some(s => s.rawItem && Number(s.rawItem.id) === 182);
            if (!has182Bucketed) {
              errors.push("Post-midnight twilight (Reykjavik bucketed): Day D twilight occasion deed ID 182 must be loaded");
            }
            const prevDayCall = capturedTwilightCalls.find(a => a[1] === 12 && a[2] === 9);
            if (!prevDayCall || prevDayCall[5] !== 6 || prevDayCall[6] !== 22) {
              errors.push(`Post-midnight twilight (Reykjavik bucketed): lookupDayBucketIds must receive shifted Day D civil date 6-22 (got ${prevDayCall ? `${prevDayCall[5]}-${prevDayCall[6]}` : "missing"})`);
            }
            const postMaghribBucketed = buildWorshipStations(reykjavikAfterMaghrib);
            if (postMaghribBucketed.some(s => s.rawItem && Number(s.rawItem.id) === 182)) {
              errors.push("Post-midnight twilight (Reykjavik bucketed): Day D twilight deed ID 182 must expire after Maghrib+1ms");
            }
          } finally {
            WorshipSchedule.lookupDayBucketIds = origLookup;
          }

          // Fallback mode (hijriDayBuckets = null): verify ID 182 also loaded during post-midnight twilight
          state.hijriDayBuckets = null;
          state.calendarSchedule = prevSchedule;
          coreHooks.invalidateWorshipCache();
          const twFallback = buildWorshipStations(reykjavikTwilight);
          if (!twFallback.some(s => s.rawItem && Number(s.rawItem.id) === 182)) {
            errors.push("Post-midnight twilight (Reykjavik fallback): Day D twilight occasion deed ID 182 must be loaded via dayRuleMatcherFn");
          }
        } finally {
          state.location = prevLocation;
          state.alertPrefs = prevAlertPrefs;
          state.timerFilters = prevTimerFilters;
          state.hijriDayBuckets = prevBuckets;
          state.calendarSchedule = prevSchedule;
        }
      } finally {
        state.coords = prevCoords;
        state.cityTimeZone = prevTz;
      }
    } finally {
      state.calcSettings = prevCalcSettings;
      state.hijri = prevHijri;
      coreHooks.invalidateWorshipCache();
    }

    }
  );

  return {
    name: "dynamic-station-attachment",
    ok: errors.length === 0,
    errors,
    summary: "Dhuhr (8 post-prayer + 5 dual-phase), Ghuroob (11 morning-evening), post-sunset Maghrib (8 post-prayer + ID 427), Ghuroob bucket invalidation, and v143 cache lockstep verified"
  };
}


function validateNormArMemoization(datasets) {
  const { errors, assert } = createAssert();
  const homeIndex = datasets?.homeIndex ?? readJson("data/mafatih_home_index.json");
  const schedule = datasets?.schedule ?? readJson("data/calendar_schedule.json").rules;
  const buckets = datasets?.buckets ?? readJson("data/calendar_schedule.json").buckets;

  // 1. Direct unit checks on getOrComputeItemNormField (non-object, empty, caching, in-place mutation invalidation)
  assert(getOrComputeItemNormField(null, "_normTitle", "title") === "", "getOrComputeItemNormField(null) must return empty string");
  assert(getOrComputeItemNormField(undefined, "_normTitle", "title") === "", "getOrComputeItemNormField(undefined) must return empty string");
  assert(getOrComputeItemNormField("text", "_normTitle", "title") === "", "getOrComputeItemNormField(primitive) must return empty string");

  const mutableItem = { id: 999999, title: "دُعاءُ الصَّباحِ", main: "أعمالُ بَينَ الطُّلوعَين", type: "أحراز وعوذات" };
  assert(getOrComputeItemNormField(mutableItem, "_normTitle", "title") === normAr("دُعاءُ الصَّباحِ"), "getOrComputeItemNormField must normalize title");
  assert(getOrComputeItemNormField(mutableItem, "_normType", "type") === normAr("أحراز وعوذات"), "getOrComputeItemNormField must normalize type");
  assert(getOrComputeItemNormField(mutableItem, "_normMain", "main") === normAr("أعمالُ بَينَ الطُّلوعَين"), "getOrComputeItemNormField must normalize main");

  // In-place mutation must invalidate cached entry for that field only
  mutableItem.title = "دعاءُ العَهدِ";
  assert(getOrComputeItemNormField(mutableItem, "_normTitle", "title") === normAr("دعاءُ العَهدِ"), "In-place edit to item.title must invalidate _normTitle cache");
  assert(getOrComputeItemNormField(mutableItem, "_normType", "type") === normAr("أحراز وعوذات"), "Unchanged field _normType must remain valid after title edit");
  mutableItem.title = "";
  assert(getOrComputeItemNormField(mutableItem, "_normTitle", "title") === "", "Clearing item.title to empty string must return empty string");

  // 2. Cold startup parity: buildWorshipStations + isTaqibatDeed + isNightPrayerSpecificDeed with getItemSearchFields returning null
  const coldItems = homeIndex.map(it => ({ ...it }));
  const warmItems = homeIndex.map(it => ({ ...it }));
  precomputeSearchFields(warmItems);

  const probeDate = new Date("2026-03-10T09:00:00Z");
  let coldSnapshot = null;
  let warmSnapshot = null;

  const collectSnapshot = (items, hookFn) => {
    let snap = null;
    withWorshipEnv(
      {
        coords: BAGHDAD_COORDS,
        cityTimeZone: BAGHDAD_TZ,
        data: items,
        calendarSchedule: schedule,
        hijriDayBuckets: buckets,
        coreHooks: { getItemSearchFields: hookFn }
      },
      () => {
        const res = buildWorshipStations(probeDate);
        const filtered = WorshipSchedule.filterWorshipSchedule(
          res.coreStations,
          res.groupedMafatih,
          res.anytimeDeeds,
          { nightPrayer: false, nawafil: true, taqibat: false, adhkar: true, fastObligatory: true, fastRecommended: true }
        );
        const taqibatIds = items.filter(it => WorshipSchedule.isTaqibatDeed(it)).map(it => it.id);
        snap = {
          stationIds: (res.coreStations || []).map(s => s.id),
          groupedCounts: Array.from((res.groupedMafatih || new Map()).entries()).map(([k, v]) => [k, v.map(d => d.id)]),
          filteredUntimedIds: (filtered.anytimeDeeds || []).map(d => d.id),
          taqibatIds
        };
      }
    );
    return snap;
  };

  coldSnapshot = collectSnapshot(coldItems, () => null);
  warmSnapshot = collectSnapshot(warmItems, getItemSearchFields);
  assert(
    JSON.stringify(coldSnapshot) === JSON.stringify(warmSnapshot),
    "Cold startup with getItemSearchFields=() => null must produce identical stations, deeds, taqibat, and night-prayer results as precomputed search fields"
  );

  // 3. Verify lazy search-helpers integration reuses getOrComputeItemNormField consistently
  const sampleCold = coldItems[0];
  const sf = computeItemSearchFields(sampleCold);
  assert(
    sf && sf._normTitle === getOrComputeItemNormField(sampleCold, "_normTitle", "title") && sf._normMain === getOrComputeItemNormField(sampleCold, "_normMain", "main"),
    "computeItemSearchFields must match getOrComputeItemNormField output for cold-cached items"
  );

  // 4. Static regression checks for deferred mainNorm, _normType caching, and hoisted islamicDayName
  const wsJs = readText("assets/js/worship-schedule.js");
  const weJs = readText("assets/js/worship-engine.js");
  const shJs = readText("assets/js/search-helpers.js");
  assert(wsJs.includes("getOrComputeItemNormField"), "worship-schedule.js must fall back to shared getOrComputeItemNormField");
  assert(wsJs.includes('getItemNormField(raw, "_normType", "type")'), "worship-schedule.js isTaqibatDeed must cache type via _normType");
  assert(weJs.includes('getItemNormField(it, "_normType", "type")'), "worship-engine.js classifyWorshipItem must cache type via _normType");
  const resolveParentBody = wsJs.slice(wsJs.indexOf("function resolveParentStationId"), wsJs.indexOf("function getValidTimeMs"));
  const classifyBody = weJs.slice(weJs.indexOf("function classifyWorshipItem"), weJs.indexOf("function analyzeTimedSpecToggleDeps"));
  assert(Boolean(resolveParentBody) && !resolveParentBody.includes("const mainNorm = getItemNormField"), "resolveParentStationId must defer mainNorm until anchorToMap === 'fajr'");
  assert(Boolean(classifyBody) && !classifyBody.includes("const mainNorm = getItemNormField"), "classifyWorshipItem must defer mainNorm until structuredAnchor and title match fail");
  assert(/const islamicDayName = normArSafe\(DOW_NAMES\[islamicDow\]\);\s*for \(let i = 0; i < state\.data\.length/.test(weJs), "buildWorshipStations must hoist islamicDayName outside the state.data loop");
  assert(shJs.includes("getOrComputeItemNormField"), "search-helpers.js must reuse getOrComputeItemNormField");

  return {
    name: "normar-memoization",
    ok: errors.length === 0,
    errors,
    summary: `WeakMap normAr cache, in-place mutation invalidation, cold/warm parity across ${homeIndex.length} home items, and deferred mainNorm verified`
  };
}

export async function validateScheduleOccasions(datasets) {
  const ds = datasets ?? loadCoreDatasets();
  const parts = [
    validateScheduleBuckets(ds),
    validateScheduleOrdering(ds),
    validateOccasionFallback(ds),
    validateOccasionNotificationRouting(ds),
    await validateFastingTaxonomy(ds),
    validateDynamicStationAttachment(ds),
    validateNormArMemoization(ds)
  ];
  const errors = parts.flatMap(p => p.errors || []);
  return {
    name: "schedule-occasions",
    ok: errors.length === 0,
    errors,
    summary: parts.map(p => `${p.name}: ${p.summary}`).join(" | ")
  };
}

await runCli(import.meta.url, validateScheduleOccasions, { loadDatasets: true });
