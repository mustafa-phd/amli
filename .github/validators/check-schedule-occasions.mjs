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
import { createMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv, withWorshipEnv, createMockStorage, runInVmSandbox, BAGHDAD_COORDS, BAGHDAD_TZ } from "./lib/mocks.mjs";
import AstroEngine from "../../assets/js/astro-engine.js";
import PrayerTiming from "../../assets/js/prayer-timing.js";
import WorshipSchedule from "../../assets/js/worship-schedule.js";
import { lookupDayBucketIds } from "../../assets/js/day-buckets.js";
import {
  state,
  coreHooks,
  CANONICAL_SHELF_ORDER,
  TIMER_FILTER_DEFS,
  normalizeTimerFilters
} from "../../assets/js/state.js";
import { addHijriDays } from "../../assets/js/core-app.js";
import {
  countFastedDays,
  getWorshipDayFastingStatus,
  setWorshipDayFastingStatus
} from "../../assets/js/worship-history.js";
import { renderTrackerChecklist } from "../../assets/js/tracker-tasbih.js";
import { getCanonicalShelf } from "../../assets/js/search-helpers.js";
import { getWorshipCacheKey, buildWorshipStations, worshipCache } from "../../assets/js/worship-engine.js";
import { CORE_STATION_GUIDES } from "../../assets/js/worship-station-guides.js";
import {
  MAJOR_HIJRI_OCCASION_MAP,
  buildHijriOccasionFocusUrl,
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
  const buckets = datasets?.buckets ?? readJson("data/hijri_day_buckets.json");
  const schedule = datasets?.schedule ?? readJson("data/calendar_schedule.json");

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
  const buckets = datasets?.buckets ?? readJson("data/hijri_day_buckets.json");
  const schedule = datasets?.schedule ?? readJson("data/calendar_schedule.json");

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
  const buckets = datasets?.buckets ?? readJson("data/hijri_day_buckets.json");
  const schedule = datasets?.schedule ?? readJson("data/calendar_schedule.json");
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
  const buckets = datasets?.buckets ?? readJson("data/hijri_day_buckets.json");
  const schedule = datasets?.schedule ?? readJson("data/calendar_schedule.json");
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
    const deed35 = readJson("data/details/chunk_1.json")["35"];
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
        /const pillStr\s*=\s*deed\.isMonthly\s*\?\s*"شهري"\s*:\s*\(\s*deed\.isOccasion\s*\?\s*"مناسبة اليوم"/.test(timesPageSrc),
        "times.js pillStr must check deed.isMonthly ('شهري') before deed.isOccasion ('مناسبة اليوم')"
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

export async function validateScheduleOccasions(datasets) {
  const ds = datasets ?? loadCoreDatasets();
  const parts = [
    validateScheduleBuckets(ds),
    validateScheduleOrdering(ds),
    validateOccasionFallback(ds),
    validateOccasionNotificationRouting(ds),
    await validateFastingTaxonomy(ds)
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
