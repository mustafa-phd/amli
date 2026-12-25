/**
 * Consolidated Schedule, Occasions & Fasting Taxonomy Validator:
 * 1. Schedule day-bucket compilation & lookup (check-schedule-buckets)
 * 2. Worship schedule chronological ordering (check-schedule-ordering)
 * 3. Occasion fallback & cache key behavior (check-occasion-fallback)
 * 4. Major Hijri occasion notification routing & focus URLs (check-occasion-notification-routing)
 * 5. Fasting taxonomy, canonical shelves, deed canonical_id resolution & contextual tasbih (check-fasting-taxonomy)
 */
import { runCli, loadCoreDatasets, readJson, readText, createAssert, runSourceChecks, VALID_RULE_TYPES, collectBucketIds, createEmptyBuckets, indexRulesIntoBuckets } from "./lib/load-data.mjs";
import { createMockDocument, withMockEnv, withWorshipEnv, withFullCatalogWorshipEnv, createMockStorage, runInVmSandbox, BAGHDAD_COORDS, BAGHDAD_TZ } from "./lib/mocks.mjs";
import TzDate from "../../assets/js/state.js";
import AstroEngine from "../../assets/js/astro-engine.js";
const PrayerTiming = AstroEngine;
import WorshipSchedule from "../../assets/js/worship-engine.js";
import { lookupDayBucketIds } from "../../assets/js/state.js";
import {
  state,
  coreHooks,
  ALERT_CATCHUP_MS,
  CANONICAL_SHELF_ORDER,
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
import { CORE_STATION_GUIDES, TIMER_FILTER_DEFS } from "../../assets/js/pages/times-interactions.js";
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
  getTasbihPresetGuide
} from "../../assets/js/tasbih-state.js";
import { getContextualTasbihPresetIds } from "../../assets/js/tasbih-modal.js";

function normBucket(b) {
  if (!b || typeof b !== "object") return { eve: [], day: [] };
  const eve = Array.isArray(b.eve_after_sunset) ? [...b.eve_after_sunset].sort((a, c) => a - c) : [];
  const day = Array.isArray(b.daytime) ? [...b.daytime].sort((a, c) => a - c) : [];
  return { eve, day };
}

function baghdadTimes(dateOrIso, settings = PrayerTiming.DEFAULT_TIMING_SETTINGS) {
  const d = dateOrIso instanceof Date ? dateOrIso : new Date(dateOrIso);
  return PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, d, settings, { timeZone: BAGHDAD_TZ });
}

function buildSlice(now, opts = {}) {
  if (opts.hijri !== undefined) state.hijri = opts.hijri ? { ...opts.hijri } : null;
  if (opts.showShuruq !== undefined) state.showShuruq = opts.showShuruq;
  if (opts.showAsrFadila !== undefined) state.showAsrFadila = opts.showAsrFadila;
  if (opts.showIshaOpt !== undefined) state.showIshaOpt = opts.showIshaOpt;
  if (opts.hijriDayBuckets !== undefined) state.hijriDayBuckets = opts.hijriDayBuckets;
  if (opts.calendarSchedule !== undefined) state.calendarSchedule = opts.calendarSchedule;
  if (opts.invalidate) coreHooks.invalidateWorshipCache();
  else worshipCache.key = "";
  const stations = buildWorshipStations(now);
  return {
    stations,
    core: worshipCache.coreStations || [],
    grouped: worshipCache.groupedMafatih || new Map(),
    standaloneTimed: Array.isArray(worshipCache.standaloneTimedDeeds) ? worshipCache.standaloneTimedDeeds : [],
    anytime: Array.isArray(worshipCache.anytimeDeeds) ? worshipCache.anytimeDeeds : [],
    map: new Map(stations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]))
  };
}

function assertAttachments(assert, label, map, rules) {
  for (const rule of rules) {
    if (rule.absent) {
      for (const id of rule.absent) {
        assert(!map.has(id), `${label} ID ${id}: must not appear on timeline (got ${JSON.stringify(map.get(id)?.parentStationId)})`);
      }
      continue;
    }
    const allowed = Array.isArray(rule.parent) ? new Set(rule.parent) : new Set([rule.parent]);
    for (const id of rule.ids) {
      const st = map.get(id);
      assert(Boolean(st) && allowed.has(st.parentStationId), `${label} ID ${id}: expected parent in ${JSON.stringify([...allowed])}, got ${JSON.stringify(st?.parentStationId)}`);
      if (!st) continue;
      if (rule.standalone) assert(Boolean(st.isStandaloneTimed), `${label} ID ${id}: expected isStandaloneTimed=true`);
      if (rule.untimed !== undefined) assert(Boolean(st.untimed) === rule.untimed, `${label} ID ${id}: expected untimed=${rule.untimed}, got ${st.untimed}`);
      if (rule.activeAt) assert(rule.activeAt >= st.time && rule.activeAt <= st.endTime, `${label} ID ${id}: expected active window at ${rule.activeAt.toISOString()}`);
      if (rule.positiveDur) assert(st.time && st.endTime && st.endTime.getTime() > st.time.getTime(), `${label} ID ${id}: expected positive duration`);
      if (rule.isWeekly !== undefined) assert(Boolean(st.isWeekly) === rule.isWeekly, `${label} ID ${id}: expected isWeekly=${rule.isWeekly}`);
      if (rule.isOccasion !== undefined) assert(Boolean(st.isOccasion) === rule.isOccasion, `${label} ID ${id}: expected isOccasion=${rule.isOccasion}`);
      if (rule.tier !== undefined) assert(WorshipSchedule.getDeedSpecificityTier(st) === rule.tier, `${label} ID ${id}: expected specificity tier ${rule.tier}, got ${WorshipSchedule.getDeedSpecificityTier(st)}`);
      if (rule.triggerPos) assert(st.rawItem?.execution_window?.trigger_position === rule.triggerPos, `${label} ID ${id}: expected trigger_position=${rule.triggerPos}`);
    }
  }
}

function assertCacheEdge(assert, label, beforeDate, afterDate, opts = {}) {
  if (opts.baseTimes) {
    const b1 = PrayerTiming.getPrayerPeriodBucket(beforeDate, opts.baseTimes, { showAsrFadila: false, showIshaOpt: false });
    const b2 = PrayerTiming.getPrayerPeriodBucket(afterDate, opts.baseTimes, { showAsrFadila: false, showIshaOpt: false });
    assert(b1 !== b2, `${label}: transition did not change getPrayerPeriodBucket (both ${b1})`);
  }
  assert(getWorshipCacheKey(beforeDate) !== getWorshipCacheKey(afterDate), `${label}: transition did not invalidate getWorshipCacheKey`);
}

export function validateScheduleBuckets(datasets) {
  const { errors, assert } = createAssert();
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
      assert(!(r.is_eve !== undefined && typeof r.is_eve !== "boolean"), `ID ${id} rule[${i}]: is_eve must be boolean`);
      assert(!(r.include_eve !== undefined && typeof r.include_eve !== "boolean"), `ID ${id} rule[${i}]: include_eve must be boolean`);
      assert(!(r.is_eve === true && r.include_eve === true), `ID ${id} rule[${i}]: cannot set both is_eve=true and include_eve=true`);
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
      assert(schedule[String(item.id)] === undefined, `ID ${item.id} (${item.entry_kind}): must be excluded from data/calendar_schedule.json`);
      assert(!(actualBucketIds.has(item.id)), `ID ${item.id} (${item.entry_kind}): must be excluded from data/hijri_day_buckets.json`);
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
      assert(JSON.stringify(expNorm) === JSON.stringify(actNorm), `hijri_day_buckets.monthly_last_day mismatch: expected ${JSON.stringify(expNorm)}, got ${JSON.stringify(actNorm)}`);
      if (buckets.monthly_last_day !== undefined) {
        assert(!(Array.isArray(buckets.monthly_last_day.eve_after_sunset) && buckets.monthly_last_day.eve_after_sunset.length === 0), "hijri_day_buckets.monthly_last_day must omit empty eve_after_sunset array");
        assert(!(Array.isArray(buckets.monthly_last_day.daytime) && buckets.monthly_last_day.daytime.length === 0), "hijri_day_buckets.monthly_last_day must omit empty daytime array");
        assert(!(expNorm.eve.length === 0 && expNorm.day.length === 0), "hijri_day_buckets.monthly_last_day must be omitted when empty");
      }
      continue;
    }
    const expectedKeys = Object.keys(expected[section]);
    const actualSection = buckets[section];
    if (expectedKeys.length === 0) {
      assert(actualSection === undefined, `data/calendar_schedule.json buckets.${section} must be omitted when empty`);
      continue;
    }
    if (!actualSection || typeof actualSection !== "object" || Array.isArray(actualSection)) {
      errors.push(`data/hijri_day_buckets.json missing section '${section}'`);
      continue;
    }
    const allKeys = new Set([...expectedKeys, ...Object.keys(actualSection)]);
    for (const k of allKeys) {
      const expNorm = normBucket(expected[section][k]);
      const actRaw = actualSection[k];
      if (actRaw && typeof actRaw === "object") {
        assert(!(Array.isArray(actRaw.eve_after_sunset) && actRaw.eve_after_sunset.length === 0), `hijri_day_buckets.${section}["${k}"] must omit empty eve_after_sunset array`);
        assert(!(Array.isArray(actRaw.daytime) && actRaw.daytime.length === 0), `hijri_day_buckets.${section}["${k}"] must omit empty daytime array`);
      }
      const actNorm = normBucket(actRaw);
      assert(JSON.stringify(expNorm) === JSON.stringify(actNorm), `hijri_day_buckets.${section}["${k}"] mismatch: expected ${JSON.stringify(expNorm)}, got ${JSON.stringify(actNorm)}`);
    }
  }

  // Canonical Shia occasion bucket & deduplicated suhoor regression checks
  const hasInBucket = (section, key, phase, id) => {
    const entry = buckets?.[section]?.[key];
    return Boolean(entry && Array.isArray(entry[phase]) && entry[phase].includes(id));
  };
  const BUCKET_REGRESSION_RULES = [
    { id: 51, label: "Dua Kumayl", present: [["hijri", "8-15", "eve_after_sunset"], ["weekday", "5", "eve_after_sunset"]], msg: "ID 51 (Dua Kumayl): must be indexed in hijri['8-15'].eve_after_sunset and weekday['5'].eve_after_sunset" },
    { id: 304, label: "Dua al-Nudbah", present: [["hijri", "10-1", "daytime"], ["hijri", "12-10", "daytime"], ["hijri", "12-18", "daytime"], ["weekday", "5", "daytime"]] },
    { id: 52, label: "Dua al-Asharat", present: [["weekday", "5", "daytime"]] },
    { id: 56, label: "Dua al-Mujir", present: ["9-13", "9-14", "9-15"].flatMap(k => [["hijri", k, "eve_after_sunset"], ["hijri", k, "daytime"]]) },
    { id: 58, label: "Dua al-Jawshan al-Kabir", present: ["9-19", "9-21", "9-23"].map(k => ["hijri", k, "eve_after_sunset"]) },
    { id: 142, label: "Dua Abi Hamzah", present: [["hijri_month", "9", "eve_after_sunset"]] },
    { id: 121, label: "Al-Munajat al-Sha'baniyyah", present: [["hijri_month", "8", "eve_after_sunset"], ["hijri_month", "8", "daytime"]] },
    { id: 120, label: "Shaban Salawat", present: [["hijri", "8-15", "eve_after_sunset"], ["hijri_month", "8", "daytime"]], absent: [["hijri_month", "8", "eve_after_sunset"]], msg: "ID 120 (Shaban Salawat): must be indexed in hijri['8-15'].eve_after_sunset and hijri_month['8'].daytime, and excluded from hijri_month['8'].eve_after_sunset" },
    { id: 110, label: "Rajab White Days", present: ["7-13", "7-14", "7-15"].map(k => ["hijri", k, "daytime"]) },
    { id: 125, label: "Shaban White Nights", present: ["8-13", "8-14", "8-15"].map(k => ["hijri", k, "eve_after_sunset"]) },
    { id: 175, label: "Last day of Ramadan", present: [["hijri_last_day", "9", "daytime"]] },
    { id: 262, label: "Ziyarat Imam Husayn on Arafah", present: [["hijri", "12-9", "eve_after_sunset"], ["hijri", "12-9", "daytime"]] },
    { id: 134, label: "Dua al-Hajj", present: [["hijri_month", "9", "eve_after_sunset"], ["hijri_month", "9", "daytime"]] },
    { id: 143, label: "duplicate Dua Abi Hamzah", unscheduled: true, absent: [["hijri_month", "9", "eve_after_sunset"]], msg: "ID 143 (duplicate Dua Abi Hamzah): must not be scheduled in calendar_schedule.json or hijri_month['9'].eve_after_sunset" },
    { id: 95, label: "Rajab daily tasbih practice", scheduled: true, present: [["hijri_month", "7", "daytime"]], absent: [["hijri_month", "7", "eve_after_sunset"]], msg: "ID 95 (Rajab daily tasbih practice): must be indexed in calendar_schedule.json and hijri_month['7'].daytime only" },
    { id: 702, label: "أعمال يوم عيد الفطر", present: [["hijri", "10-1", "daytime"]] },
    { id: 197, label: "Safar supplication", present: [["hijri_month", "2", "daytime"]] },
    { id: 402, label: "structural_note", unscheduled: true, notInBuckets: true, msg: "ID 402 (structural_note): must be excluded from calendar_schedule.json and hijri_day_buckets.json" },
    { id: 211, label: "Nisan water", scheduled: true, present: [["solar_range", "4-14..5-13", "daytime"]], msg: "ID 211 (Nisan water): must be indexed in calendar_schedule.json and hijri_day_buckets.json solar_range['4-14..5-13'].daytime" },
    { id: 210, label: "Nowruz", present: [["solar_date", "3-21", "daytime"]] }
  ];
  for (const r of BUCKET_REGRESSION_RULES) {
    const failed = [];
    if (r.scheduled && !Array.isArray(schedule[String(r.id)])) failed.push("calendar_schedule");
    if (r.unscheduled && schedule[String(r.id)] !== undefined) failed.push("calendar_schedule(must be absent)");
    if (r.notInBuckets && actualBucketIds.has(r.id)) failed.push("hijri_day_buckets(must be absent)");
    for (const [sec, k, ph] of r.present || []) if (!hasInBucket(sec, k, ph, r.id)) failed.push(`${sec}['${k}'].${ph}`);
    for (const [sec, k, ph] of r.absent || []) if (hasInBucket(sec, k, ph, r.id)) failed.push(`!${sec}['${k}'].${ph}`);
    if (failed.length) errors.push(r.msg || `ID ${r.id} (${r.label}): failed bucket checks [${failed.join(", ")}]`);
  }
  const shaban14Res = lookupDayBucketIds(buckets, 8, 14, 29, 4, 1, 21);
  assert(!(shaban14Res.eveIds.includes(120) || !shaban14Res.dayIds.includes(120)), "ID 120 (Shaban Salawat): must remain absent from non-15 Shaban eveIds (8-14) while staying in dayIds");
  const shaban15Res = lookupDayBucketIds(buckets, 8, 15, 29, 5, 1, 22);
  assert(!(!shaban15Res.eveIds.includes(120) || !shaban15Res.dayIds.includes(120)), "ID 120 (Shaban Salawat): must appear in both eveIds and dayIds on 15 Shaban (8-15)");
  const solarDateKeys = Object.keys(buckets.solar_date || {});
  assert(!(solarDateKeys.includes("4-14") || solarDateKeys.includes("5-13")), `buckets.solar_date must not contain Nisan span keys (got keys: ${JSON.stringify(solarDateKeys)})`);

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
    assert(res.dayIds.includes(211) === bnd.expectMatch, `lookupDayBucketIds(${bnd.label}): expected ID 211 present=${bnd.expectMatch}, got ${res.dayIds.includes(211)}`);
  }
  const nowruzRes = lookupDayBucketIds(buckets, 6, 10, 29, 2, 3, 21);
  assert(nowruzRes.dayIds.includes(210), "lookupDayBucketIds(3-21 Nowruz): expected ID 210 in dayIds");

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

  withFullCatalogWorshipEnv(
    {
      calcSettings: { ...PrayerTiming.DEFAULT_TIMING_SETTINGS },
      data: full,
      includeDailyItems: false,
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
    const assertOrder = (list, a, b, label) => {
      const ia = indexOfId(list, a), ib = indexOfId(list, b);
      assert(ia !== -1 && ib !== -1 && ia < ib, `${label} must place ${a} (${ia}) before ${b} (${ib})`);
    };
    const morningNow = new Date("2026-12-17T06:00:00Z"); // 09:00+03:00
    const morningPart = WorshipSchedule.partitionStations(morningNow, buildSlice(morningNow, { hijri: { year: 1448, month: 7, day: 7 } }).stations);
    assertOrder(morningPart.upcoming, "dhuhr", "asr", "Morning upcoming");
    assertOrder(morningPart.upcoming, "maghrib", "isha", "Morning upcoming");

    const afternoonNow = new Date("2026-12-17T10:00:00Z"); // 13:00+03:00 (after Dhuhr)
    const afternoonPart = WorshipSchedule.partitionStations(afternoonNow, buildSlice(afternoonNow).stations);
    assertOrder(afternoonPart.activeNow, "dhuhr", "asr", "Afternoon activeNow");
    assertOrder(afternoonPart.upcoming, "maghrib", "isha", "Afternoon upcoming");

    // 2. Friday Eve (2026-12-17 after sunset -> Islamic Friday Eve, Rajab 1448)
    const fridayEveNow = new Date("2026-12-17T15:30:00Z"); // 18:30+03:00 (after Maghrib)
    const fridayEveSlice = buildSlice(fridayEveNow, { hijri: { year: 1448, month: 7, day: 8 } });
    const fridayEvePart = WorshipSchedule.partitionStations(fridayEveNow, fridayEveSlice.stations);
    assertOrder(fridayEvePart.activeNow, "maghrib", "isha", "Evening activeNow");

    const eveAnytime = fridayEveSlice.anytime;
    assert(eveAnytime.length > 0, "Friday Eve anytimeDeeds must be non-empty");
    let prevTier = 0;
    for (const st of eveAnytime) {
      const t = WorshipSchedule.getDeedSpecificityTier(st);
      assert(t >= prevTier, `Friday Eve anytimeDeeds tier ordering broken at ${st.id} (tier ${t} < prev ${prevTier})`);
      prevTier = t;
    }

    // Friday Eve eve_deeds drawer ordering: weekly practice deeds (m-18, m-51) ahead of all-Rajab (m-105), numeric ID order (reference_notes m-17, m-394 excluded)
    const sortedFriEve = WorshipSchedule.sortDrawerDeeds(fridayEveNow, fridayEveSlice.stations.filter(st => st.rawItem && st.parentStationId === "eve_deeds"));
    const [idx17, idx18, idx51, idx394, idx105] = ["m-17", "m-18", "m-51", "m-394", "m-105"].map(id => indexOfId(sortedFriEve, id));
    assert(idx17 === -1 && idx394 === -1, `Friday Eve eve_deeds must exclude reference_note virtue essays m-17 (${idx17}) and m-394 (${idx394})`);
    assert(idx18 !== -1 && idx51 !== -1, `Friday Eve eve_deeds should contain m-18 (${idx18}) and m-51 (${idx51})`);
    assert(idx105 !== -1, `Friday Eve in Rajab eve_deeds should contain all-Rajab m-105 (${idx105})`);
    if (idx18 !== -1 && idx51 !== -1 && idx105 !== -1) {
      assert(idx18 < idx51, `Friday Eve eve_deeds should order numeric IDs m-18 (${idx18}) < m-51 (${idx51})`);
      assert(idx51 < idx105, `Friday Eve eve_deeds should order weekly m-51 (${idx51}) ahead of all-Rajab m-105 (${idx105})`);
    }

    // 3. Friday daytime (2026-12-18): newly active weekly/occasion deeds at index 0 of anytimeDeeds
    const fridayDayNow = new Date("2026-12-18T07:00:00Z"); // 10:00+03:00
    const fridayAnytime = buildSlice(fridayDayNow, { hijri: { year: 1448, month: 7, day: 8 } }).anytime;
    assert(fridayAnytime.length > 0, "Friday daytime anytimeDeeds must be non-empty");
    if (fridayAnytime.length > 0) {
      const firstTier = WorshipSchedule.getDeedSpecificityTier(fridayAnytime[0]);
      assert(firstTier < 5, `Friday daytime anytimeDeeds[0] (${fridayAnytime[0].id}) must be occasion/weekly (tier < 5), got tier=${firstTier}`);
    }

    // 4. 23 Ramadan (1448-09-23) eve_deeds drawer ordering: Laylat al-Qadr (m-164, m-173) ahead of all-Ramadan (m-130..m-139)
    const qadrEveNow = new Date("2027-03-01T16:30:00Z"); // 19:30+03:00 (after sunset)
    const qadrEveDeeds = WorshipSchedule.sortDrawerDeeds(
      qadrEveNow,
      buildSlice(qadrEveNow, { hijri: { year: 1448, month: 9, day: 23 } }).stations.filter(st => st.rawItem && st.parentStationId === "eve_deeds")
    );
    const [idx164, idx173] = ["m-164", "m-173"].map(id => indexOfId(qadrEveDeeds, id));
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
    const shaban15EveDeeds = buildSlice(new Date("2027-01-22T15:30:00Z"), { hijri: { year: 1448, month: 8, day: 15 } }).stations.filter(st => st.rawItem && st.parentStationId === "eve_deeds");
    assert(indexOfId(shaban15EveDeeds, "m-120") !== -1, "15 Sha'ban eve (1448-08-15) eve_deeds must include ID 120 (m-120 Shaban Salawat)");
    const shaban14EveDeeds = buildSlice(new Date("2027-01-21T15:30:00Z"), { hijri: { year: 1448, month: 8, day: 14 } }).stations.filter(st => st.rawItem && st.parentStationId === "eve_deeds");
    assert(indexOfId(shaban14EveDeeds, "m-120") === -1, "Non-15 Sha'ban eve (1448-08-14) eve_deeds must not include ID 120 (m-120 Shaban Salawat)");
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

    const collectIds = (now, opts) => {
      const sl = buildSlice(now, opts);
      return collectMafatihIds(sl.stations, sl.anytime);
    };
    const checkFallbackParity = (label, expectedIds, actualIds, modeLabel) => {
      const diff = diffSets(expectedIds, actualIds);
      const unexpectedExtra = diff.extra.filter(id => Boolean(schedule[String(id)]));
      assert(diff.missing.length === 0 && unexpectedExtra.length === 0, `${label} ${modeLabel} diverged from bucketed: missing=[${diff.missing.join(",")}], extra=[${unexpectedExtra.join(",")}]`);
    };

    for (const sc of scenarios) {
      const idsBucketed = collectIds(sc.now, { hijri: sc.hijri, hijriDayBuckets: buckets, calendarSchedule: schedule });
      const idsFallbackWithSched = collectIds(sc.now, { hijriDayBuckets: null, calendarSchedule: schedule });
      const idsFallbackNoSched = collectIds(sc.now, { hijriDayBuckets: null, calendarSchedule: null });

      checkFallbackParity(sc.label, idsBucketed, idsFallbackWithSched, "fallback (with schedule)");
      checkFallbackParity(sc.label, idsBucketed, idsFallbackNoSched, "fallback (null schedule)");
      assert(idsFallbackNoSched.size >= sc.expectMinCount, `${sc.label} fallback (null schedule) surfaced too few items (${idsFallbackNoSched.size})`);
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

    // Dedicated ew.eve_dates fallback parity check for ID 120 & ID 51 on 15 Shaban eve (v186)
    const shaban15EveNow = new Date("2027-01-22T16:30:00Z"); // 19:30+03:00 after sunset
    const shaban15Bucketed = collectIds(shaban15EveNow, { hijri: { year: 1448, month: 8, day: 15 }, hijriDayBuckets: buckets, calendarSchedule: schedule });
    const shaban15NoSched = collectIds(shaban15EveNow, { hijriDayBuckets: null, calendarSchedule: null });
    assert(shaban15Bucketed.has(120), "15 Shaban eve bucketed mode must include ID 120");
    assert(shaban15NoSched.has(120), "15 Shaban eve fallback (null schedule) must include ID 120 via ew.eve_dates");
    assert(shaban15Bucketed.has(51), "15 Shaban eve bucketed mode must include ID 51 (Dua Kumayl)");
    assert(shaban15NoSched.has(51), "15 Shaban eve fallback (null schedule) must include ID 51 (Dua Kumayl)");

    const eidChecks = [
      { label: "Eid al-Fitr (10-1)", hijri: { year: 1448, month: 10, day: 1 }, now: new Date("2027-03-09T07:00:00Z") },
      { label: "Eid al-Adha (12-10)", hijri: { year: 1448, month: 12, day: 10 }, now: new Date("2027-05-16T07:00:00Z") },
      { label: "Eid al-Ghadir (12-18)", hijri: { year: 1448, month: 12, day: 18 }, now: new Date("2027-05-24T07:00:00Z") }
    ];
    for (const check of eidChecks) {
      assert(collectIds(check.now, { hijri: check.hijri, hijriDayBuckets: buckets, calendarSchedule: schedule }).has(304), `${check.label} bucketed mode must include ID 304 (Dua al-Nudbah)`);
      assert(collectIds(check.now, { hijriDayBuckets: null, calendarSchedule: schedule }).has(304), `${check.label} schedule fallback must include ID 304 (Dua al-Nudbah)`);
      assert(collectIds(check.now, { hijriDayBuckets: null, calendarSchedule: null }).has(304), `${check.label} null-schedule fallback must include ID 304 (Dua al-Nudbah)`);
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
      const dayIds = collectIds(wp.now, { hijri: { year: 1448, month: 2, day: 5 + wp.dow }, hijriDayBuckets: buckets, calendarSchedule: schedule });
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
    assert(keyWithoutSched !== keyWithSched, `getWorshipCacheKey must change when state.calendarSchedule loads (both returned ${keyWithoutSched})`);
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

  // 1. Verify MAJOR_HIJRI_OCCASION_MAP completeness (18 occasions: 5 eve + 13 day)
  assert(MAJOR_HIJRI_OCCASION_MAP.size === 18, `MAJOR_HIJRI_OCCASION_MAP must contain 18 major occasions, got ${MAJOR_HIJRI_OCCASION_MAP.size}`);
  for (const [key, occ] of MAJOR_HIJRI_OCCASION_MAP.entries()) {
    const url = buildHijriOccasionFocusUrl(key, occ.phase);
    const expectedUrl = `/?focus=occasion&occ=${encodeURIComponent(key)}&phase=${encodeURIComponent(occ.phase)}`;
    assert(url === expectedUrl, `buildHijriOccasionFocusUrl(${key}, ${occ.phase}) must return ${expectedUrl}, got ${url}`);
  }
  assert(buildHijriOccasionFocusUrl("", "") === "/?focus=daily-deeds", "buildHijriOccasionFocusUrl('', '') must preserve backward-compatible fallback '/?focus=daily-deeds'");

  // 2. Verify alert-sync.js, sw.js, and times.js wiring
  runSourceChecks(assert, [
    { file: "assets/js/alert-sync.js", mustInclude: ["occasionKey", "occasionPhase", "buildHijriOccasionFocusUrl("], msg: "assets/js/alert-sync.js must attach occasionKey, occasionPhase, and phase-aware focus URL to Hijri occasion alerts" },
    { file: "sw.js", mustInclude: ["notifData.occasionKey = st.occasionKey", "notifData.occasionPhase = st.occasionPhase", "type: 'FOCUS_OCCASION'", "type: 'FOCUS_DAILY_DEEDS'"], msg: "sw.js must forward occasionKey/occasionPhase and post FOCUS_OCCASION while keeping FOCUS_DAILY_DEEDS fallback" },
    { file: "assets/js/pages/times.js", mustInclude: ['focusVal === "occasion"', 'params.delete("occ")', 'params.delete("phase")', 'e?.data?.type === "FOCUS_OCCASION"', 'e?.data?.type === "FOCUS_DAILY_DEEDS"'], msg: "assets/js/pages/times.js must consume FOCUS_OCCASION / ?focus=occasion&occ&phase and clean URL params" },
    { file: "assets/js/pages/times-interactions.js", mustInclude: ["findOccasionTimedStationWrap(", "openAndScrollStationDrawer("], msg: "assets/js/pages/times-interactions.js must route occasion focus to timed stations or untimed shelf" }
  ]);

  // 3. Verify buildSwSchedulePayload preserves occasionKey, occasionPhase, and URL
  const sampleFire = new Date("2026-07-01T04:00:00Z");
  const sampleNow = new Date("2026-07-01T03:00:00Z");
  let payloadChecked = false;
  withFullCatalogWorshipEnv(
    {
      calcSettings: { ...PrayerTiming.DEFAULT_TIMING_SETTINGS },
      data: full,
      includeDailyItems: false,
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
          title: "إعمالي — تذكير بمناسبة هجرية",
          body: "ليلة القدر الثالثة",
          url: buildHijriOccasionFocusUrl("9-23", "eve"),
          time: sampleFire
        }
      ]);
      const st = payload?.stations?.find(x => x.id === "hijri_occ_9_23");
      assert(Boolean(st) && st.occasionKey === "9-23" && st.occasionPhase === "eve" && st.url === "/?focus=occasion&occ=9-23&phase=eve", "buildSwSchedulePayload must serialize occasionKey, occasionPhase, and phase-aware URL");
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
        const { grouped, standaloneTimed, anytime } = buildSlice(now, { hijri: { year: 1448, month: occ.month, day: occ.day } });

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
          assert(rawId == null || !timedIds.has(rawId), `Occasion ${key}: timed deed #${rawId} must not be duplicated in anytimeDeeds (#dailyUntimedWrap)`);
          if (d && d.isOccasion === true) untimedOccasionDeeds.push(d);
        }

        if (EVE_OCCASION_KEYS.has(key)) {
          const hasEveTimed = timedOccasionStations.includes("eve_deeds") || timedOccasionStations.includes("sahar");
          assert(hasEveTimed, `Eve occasion ${key} (${occ.name}) must route to eve_deeds or sahar timed station (found: [${timedOccasionStations.join(", ")}])`);
          routedCount++;
        } else if (key === "1-1") {
          const hasDeed195Untimed = untimedOccasionDeeds.some(
            d => Number(d?.rawItem?.id) === 195 && d.isOccasion === true
          );
          assert(timedOccasionStations.length === 0 && hasDeed195Untimed, `1 Muharram (1-1) must route deed #195 to #dailyUntimedWrap with zero timed occasion stations (stations: [${timedOccasionStations.join(", ")}])`);
          routedCount++;
        } else if (MIXED_DAY_OCCASION_KEYS.has(key)) {
          assert(timedOccasionStations.length > 0, `Mixed daytime occasion ${key} (${occ.name}) must surface primary timed occasion deeds in a timed station`);
          routedCount++;
        } else if (UNTIMED_DAY_OCCASION_KEYS.has(key)) {
          const hasLeakedDaytimeCard =
            timedOccasionStations.includes("morning_deeds") ||
            timedOccasionStations.includes("standalone_timed") ||
            timedOccasionStations.includes("shuruq");
          assert(untimedOccasionDeeds.length > 0 && !hasLeakedDaytimeCard, `Untimed daytime occasion ${key} (${occ.name}) must surface occasion deeds in #dailyUntimedWrap without leaking into morning_deeds/standalone_timed/shuruq (stations: [${timedOccasionStations.join(", ")}])`);
          routedCount++;
        } else {
          assert(timedOccasionStations.length > 0 || untimedOccasionDeeds.length > 0, `Occasion ${key} (${occ.name}) must resolve to at least one visible Home container`);
          routedCount++;
        }
      }

      assert(routedCount === 18, `Expected 18 verified occasions, got ${routedCount}`);

      // 5. Verify all 16 dual-phase all-day occasions route to anytimeDeeds during daytime (0 leaks into morning_deeds/standalone_timed/shuruq) and eve_deeds/sahar at night
      const prevShowShuruq = state.showShuruq;
      const dayNow = new Date("2026-07-01T07:00:00Z"); // 10:00 Baghdad (Wednesday daytime)
      const eveNow = new Date("2026-07-01T16:30:00Z"); // 19:30 Baghdad (after Maghrib)
      for (const tc of DUAL_PHASE_ALL_DAY_CASES) {
        for (const showShuruq of [false, true]) {
          const { grouped, standaloneTimed, anytime } = buildSlice(dayNow, { hijri: tc.hijri, showShuruq });
          const inAnytime = anytime.some(d => Number(d?.rawItem?.id) === tc.id);
          const leakedTimedStations = [];
          for (const [stationId, list] of grouped.entries()) {
            if (Array.isArray(list) && list.some(d => Number(d?.rawItem?.id) === tc.id)) leakedTimedStations.push(stationId);
          }
          if (standaloneTimed.some(d => Number(d?.rawItem?.id) === tc.id)) leakedTimedStations.push("standalone_timed");
          assert(inAnytime && leakedTimedStations.length === 0, `Dual-phase occasion #${tc.id} (${tc.hijri.month}-${tc.hijri.day}, showShuruq=${showShuruq}) daytime: expected anytimeDeeds only, got inAnytime=${inAnytime} timed=[${leakedTimedStations.join(", ")}]`);
        }

        const { grouped: eveGrouped, anytime: eveAnytime } = buildSlice(eveNow, { hijri: addHijriDays(tc.hijri, -1), showShuruq: false });
        const inEveTimed =
          (eveGrouped.get("eve_deeds") || []).some(d => Number(d?.rawItem?.id) === tc.id) ||
          (eveGrouped.get("sahar") || []).some(d => Number(d?.rawItem?.id) === tc.id);
        const inEveAnytime = eveAnytime.some(d => Number(d?.rawItem?.id) === tc.id);
        assert(inEveTimed && !inEveAnytime, `Dual-phase occasion #${tc.id} (${tc.hijri.month}-${tc.hijri.day}) eve: expected eve_deeds/sahar timed station only, got inEveTimed=${inEveTimed} inEveAnytime=${inEveAnytime}`);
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
          assert(trackerEls.get("trackerFastingBox").getAttribute("aria-label").includes("يوم عيد يحرم صيامه شرعاً"), `${label}: #trackerFastingBox aria-label must show prohibited Eid copy`);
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
        assert(ashuraSub.includes("غير مستحب") && !ashuraSub.includes("صيام مستحب"), `Ashura #trackerFastingSub must show non-recommended notice (got "${ashuraSub}")`);
        assert(trackerEls.get("trackerFastingToggleBtn").hidden === false, "Ashura #trackerFastingToggleBtn must remain available");
        assert(typeof trackerEls.get("trackerFastingBox").onclick === "function", "Ashura #trackerFastingBox.onclick must remain active");
        trackerEls.get("trackerFastingToggleBtn").onclick();
        assert(toasts.length > 0 && !toasts.some(t => t.includes("مستحب")), `Ashura fasting toggle toast must avoid recommended fasting copy (got ${JSON.stringify(toasts)})`);
        assert(!trackerEls.get("trackerFastingSub").textContent.includes("مستحب"), `Ashura fasted #trackerFastingSub must avoid recommended copy (got "${trackerEls.get("trackerFastingSub").textContent}")`);
        assert(trackerEls.get("trackerFastingToggleBtn").getAttribute("aria-pressed") === "true", "Ashura fasting toggle must update aria-pressed to true");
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
  assert(amlJs.includes("async function resolveCanonicalDeed(") && amlJs.includes("syncDeedUrlId(") && amlJs.includes("visited.has(canonicalId)"), "assets/js/pages/aml.js must define resolveCanonicalDeed with visited-ID cycle guard and syncDeedUrlId URL normalization");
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
  withFullCatalogWorshipEnv(
    {
      calcSettings: settings,
      data: full,
      dataById: byId,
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
      const ramadanStations = buildSlice(ramadanNow, { hijri: { year: 1448, month: 9, day: 8 } }).stations;
      const imsak = ramadanStations.find(s => s.id === "imsak");
      const iftar = ramadanStations.find(s => s.id === "iftar");
      assert(Boolean(imsak && iftar), "A Ramadan day must expose both imsak and iftar stations");
      const ptR = baghdadTimes(ramadanNow, settings).pt;
      if (imsak && iftar) {
        assert(imsak.fastingType === "obligatory" && iftar.fastingType === "obligatory", "Ramadan stations must be obligatory fasting");
        assert(imsak.time.getTime() === ptR.fajr.getTime() - 10 * 60000 && imsak.endTime.getTime() === ptR.fajr.getTime(), "Imsak must run from Fajr-10min to Fajr");
        assert(iftar.time.getTime() === ptR.maghrib.getTime(), "Iftar must start at Maghrib");
      }
      // بين الغروب والمغرب: اليوم الهجري الجديد بدأ لكن صيام اليوم المنصرم لم ينتهِ، فيبقى إفطاره (لا إفطار الغد) حتى يمرّ المغرب
      {
        const betweenNow = new Date(ptR.sunset.getTime() + 60000);
        assert(betweenNow.getTime() < ptR.maghrib.getTime(), "Test premise: Ja'fari Maghrib follows sunset");
        const between = buildSlice(betweenNow, { hijri: { year: 1448, month: 9, day: 9 } }).stations;
        const iftarBetween = between.find(s => s.id === "iftar");
        assert(Boolean(iftarBetween) && Math.abs(iftarBetween.time.getTime() - ptR.maghrib.getTime()) < 1000, "Between sunset and Maghrib the pending iftar of the finishing day must stay on the page");
        assert(!between.some(s => s.id === "imsak"), "Between sunset and Maghrib tomorrow's imsak must not replace the pending iftar yet");
        const afterNow = new Date(ptR.maghrib.getTime() + 30 * 60000);
        const afterStations = buildSlice(afterNow).stations;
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
      const mondayStations = buildSlice(new Date("2026-12-14T09:00:00Z"), { hijri: { year: 1448, month: 7, day: 3 } }).stations;
      assert(mondayStations.some(s => s.id === "iftar" && s.fastingType === "recommended"), "A Monday must expose recommended fasting stations");
      const monDefault = idsOf(WorshipSchedule.filterWorshipSchedule(mondayStations, null, [], normalizeTimerFilters(undefined)).coreStations);
      assert(!monDefault.has("imsak") && !monDefault.has("iftar"), "Recommended fasting stays hidden under default filters");
      const monOn = idsOf(WorshipSchedule.filterWorshipSchedule(mondayStations, null, [], { ...normalizeTimerFilters(undefined), fastRecommended: true }).coreStations);
      assert(monOn.has("imsak") && monOn.has("iftar"), "fastRecommended=true must show recommended fasting stations");
      assert(!buildSlice(new Date("2026-12-15T09:00:00Z"), { hijri: { year: 1448, month: 7, day: 4 } }).stations.some(s => s.id === "imsak" || s.id === "iftar"), "An ordinary day must not expose fasting stations");

      // 7. ساعات النهار الاثنتا عشرة بطاقات منفردة بوقت كل ساعة، ونافلة الصبح في محطة نافلة الفجر، وأعمال السحر والصباح مخفية عند خلوها
      const daySlice = buildSlice(new Date("2026-12-16T02:50:00Z"), { hijri: { year: 1448, month: 4, day: 10 } }); // 05:50 بغداد
      const byDeed = daySlice.map;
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
      const morningCore = (worshipCache.coreStations || []).find(s => s.id === "morning_deeds");
      assert(Boolean(morningCore) && morningCore.name === "أعمال الصباح" && morningCore.heroEligible === false, "morning_deeds (أعمال الصباح) core station must exist with heroEligible === false");
      assert(filteredOrd.coreStations.some(s => s.id === "morning_deeds"), "morning_deeds must appear in filtered coreStations when morning deeds are attached");
      assert(Object.hasOwn(WorshipSchedule.CORE_STATION_ORDER, "morning_deeds"), "CORE_STATION_ORDER must contain morning_deeds");
      assert(Object.hasOwn(CORE_STATION_GUIDES, "morning_deeds"), "CORE_STATION_GUIDES must contain morning_deeds");
      const filteredNoAdhkarOrd = WorshipSchedule.filterWorshipSchedule(
        worshipCache.coreStations,
        worshipCache.groupedMafatih,
        worshipCache.anytimeDeeds,
        { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, adhkar: false }
      );
      assert(!filteredNoAdhkarOrd.coreStations.some(s => s.id === "morning_deeds"), "morning_deeds must hide automatically when it has 0 attached deeds (adhkar=false)");
      assert(!filteredOrd.coreStations.some(s => s.id === "bayn"), "Removed bayn station must not appear in filtered coreStations");
      assert(!Object.hasOwn(WorshipSchedule.CORE_STATION_ORDER, "bayn"), "CORE_STATION_ORDER must not contain bayn");
      assert(!Object.hasOwn(CORE_STATION_GUIDES, "bayn"), "CORE_STATION_GUIDES must not contain bayn");

      // 7b. الأعمال الشهرية (#207، #209) لا تصدر isMonthly الميتة مع إبقاء isOccasion: true، وبطاقات #dailyUntimedWrap بلا شارات تكرار
      const day1Stations = buildSlice(new Date("2026-10-12T07:00:00Z"), { hijri: { year: 1448, month: 5, day: 1 } }).stations; // 10:00 بغداد
      for (const monthlyId of [207, 209]) {
        const entry = day1Stations.find(s => s.rawItem && s.rawItem.id === monthlyId);
        assert(Boolean(entry) && entry.untimed === true, `Hijri day 1 monthly deed #${monthlyId} must appear as an untimed entry`);
        assert(entry?.isMonthly === undefined, `Hijri day 1 monthly deed #${monthlyId} must not emit dead isMonthly field`);
        assert(entry?.isOccasion === true, `Hijri day 1 monthly deed #${monthlyId} must preserve isOccasion: true`);
      }
      assert(WorshipSchedule.getShelfDeedRecurrencePill === undefined, "getShelfDeedRecurrencePill must be removed from WorshipSchedule");
      runSourceChecks(assert, [
        { file: "assets/js/alert-sync.js", mustExclude: [['"morning_deeds"', "alert-sync.js must not reference morning_deeds"], ['"bayn"', "alert-sync.js must not reference bayn"]] },
        { file: "assets/js/pages/times.js", mustInclude: [["worship-section-divider", "times.js must render worship-section-divider"]], mustExclude: [["shelf-deed-pill", "times.js must remove shelf-deed-pill from #dailyUntimedWrap"], ["worship-group-divider", "times.js must remove .worship-group-divider"]] },
        { file: "assets/css/times.css", mustInclude: [[".worship-section-divider", "times.css must style .worship-section-divider"]], mustExclude: [[".shelf-deed-pill", "times.css must remove .shelf-deed-pill"], [".worship-group-divider", "times.css must remove .worship-group-divider"]] }
      ]);
      state.hijri = { year: 1448, month: 4, day: 10 };
      worshipCache.key = "";
      assert(WorshipSchedule.DAILY_UNTIMED_SECTIONS.length === 7 && WorshipSchedule.DAILY_UNTIMED_SECTIONS.map(s => s.key).join(",") === "prayers,duas,ziyarat,adhkar,amal,purpose_specific,bedtime", "DAILY_UNTIMED_SECTIONS must group untimed deeds by devotional type (prayers, duas, ziyarat, adhkar, amal) plus purpose_specific and bedtime");
      assert(!WorshipSchedule.DAILY_UNTIMED_SECTIONS.some(s => ["today", "annual", "monthly", "weekday", "daily_general", "occasions"].includes(s.key)), "DAILY_UNTIMED_SECTIONS must not include undifferentiated 'today' or recurrence-based subsections");
      assert(WorshipSchedule.DAILY_UNTIMED_SECTIONS.some(s => s.key === "purpose_specific" && s.label === "أدعية لحاجات وأغراض محددة"), "DAILY_UNTIMED_SECTIONS must include أدعية لحاجات وأغراض محددة");
      assert(WorshipSchedule.DAILY_UNTIMED_SECTIONS.some(s => s.key === "bedtime" && s.label === "قبل النوم"), "DAILY_UNTIMED_SECTIONS must include قبل النوم");
      assert(WorshipSchedule.getDailyUntimedSection({ id: "p-1", kind: "صلوات ركعتية", name: "صلاة" }) === "prayers", "Prayer untimed deed must categorize under prayers section");
      assert(WorshipSchedule.getDailyUntimedSection({ id: "d-1", kind: "أدعية", name: "دعاء" }) === "duas", "Dua untimed deed must categorize under duas section");
      assert(WorshipSchedule.getDailyUntimedSection({ id: "z-1", kind: "زيارات وإذن دخول ووداع", name: "زيارة" }) === "ziyarat", "Ziyarah untimed deed must categorize under ziyarat section");
      assert(WorshipSchedule.getDailyUntimedSection({ id: "a-1", kind: "تسبيحات وتهليلات واستغفار", name: "تسبيح" }) === "adhkar", "Dhikr untimed deed must categorize under adhkar section");
      assert(WorshipSchedule.getDailyUntimedSection({ id: "m-1", kind: "أعمال ومناسك", name: "عمل مناسبة" }) === "amal", "Amal untimed deed must categorize under amal section");
      assert(WorshipSchedule.getDailyUntimedSection(byDeed.get(558)) === "bedtime", "Bedtime deed 558 must categorize under bedtime section");
      assert(WorshipSchedule.getDailyUntimedSection(byDeed.get(542)) === "purpose_specific", "Purpose-specific deed 542 must categorize under purpose_specific section");
      assert(byDeed.get(446)?.parentStationId === "nafila_fajr", `Deed 446 (نافلة صلاة الصبح) must attach to nafila_fajr (got ${JSON.stringify(byDeed.get(446)?.parentStationId)})`);
      for (const id of OFF_TIMES_PAGE_IDS) {
        assert(!byDeed.has(id), `Deed ${id} must not appear on the times page`);
      }

      // 8. نهايات المحطات: لكل محطة بداية ونهاية معروفتان، والظهر تنتهي قبل العصر والمغرب قبل العشاء (مع فضيلة العصر والعشاء وبدونها)
      for (const [fad, ish] of [[false, false], [true, true]]) {
        const coreNow = buildSlice(new Date("2026-12-16T09:00:00Z"), { showAsrFadila: fad, showIshaOpt: ish }).stations.filter(s => s.isCore);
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
      for (const id of [3, 8, 365, 413, 424, 436, 437]) assert(phaseOf(id) === "after", `Deed ${id} must be an after-prayer deed (got ${phaseOf(id)})`);
      for (const id of [444, 558, 559, 560, 561, 562, 672, 674, 675, 696]) assert(phaseOf(id) === "general", `Bedtime/wake-up deed ${id} must default to the general phase (got ${phaseOf(id)})`);
    }
  );

  return {
    name: "fasting-taxonomy",
    ok: errors.length === 0,
    errors,
    summary: `${CANONICAL_SHELF_ORDER.length} categories (incl. تعلم), fasting classification + imsak/iftar stations + filters, 12 standalone day-hour deeds, monthly deeds (#207/#209) without dead isMonthly, morning_deeds grouped drawer + empty hiding, and نافلة الصبح attachment verified`
  };
}

const POST_PRAYER_IDS = [413, 424, 436, 437, 131, 132, 133];
const DAILY_POST_PRAYER_IDS = [413, 424, 436, 437];
const DAILY_PRE_PRAYER_IDS = [408];
const BEDTIME_ISHA_IDS = [444, 558, 559, 560, 675, 696];
const DAYTIME_DUAL_PHASE_IDS = [191, 192, 195, 196, 238];
const MORNING_EVENING_IDS = [9, 447, 448, 552, 554, 556, 557];
const GHUROOB_EVENING_IDS = [9, 447, 448, 554, 556, 557];
const MULTI_HOUR_SUNRISE_IDS = [304, 207, 257, 258, 259, 261, 262];

function buildContextForTimestamp(now, showShuruq = false) {
  const baseTimes = baghdadTimes(now);
  const prevBaseTimes = baghdadTimes(PrayerTiming.shiftCalendarDate(now, -1, BAGHDAD_TZ));
  const nextBaseTimes = baghdadTimes(PrayerTiming.shiftCalendarDate(now, 1, BAGHDAD_TZ));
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
  const { errors, assert } = createAssert();
  const full = datasets?.full ?? readJson("data/mafatih_full.json");
  const buckets = datasets?.buckets ?? readJson("data/calendar_schedule.json").buckets;

  if (!Array.isArray(full) || full.length === 0) {
    errors.push("data/mafatih_full.json must be a non-empty array");
    return { name: "dynamic-station-attachment", ok: false, errors, summary: "empty dataset" };
  }

  const byId = new Map(full.map(it => [it.id, it]));
  const allTargetIds = new Set([
    ...POST_PRAYER_IDS, ...DAILY_POST_PRAYER_IDS, ...DAILY_PRE_PRAYER_IDS, ...BEDTIME_ISHA_IDS,
    404, 410, 433, 461, 52, 182, 543,
    ...DAYTIME_DUAL_PHASE_IDS, ...MORNING_EVENING_IDS, ...MULTI_HOUR_SUNRISE_IDS
  ]);
  for (const id of allTargetIds) {
    assert(byId.has(id), `Missing required deed ID ${id} in data/mafatih_full.json`);
  }
  if (errors.length > 0) {
    return { name: "dynamic-station-attachment", ok: false, errors, summary: "missing target deeds" };
  }

  const checkAttachments = (label, map, rules) => assertAttachments(assert, label, map, rules);
  const checkCacheEdge = (label, beforeDate, afterDate, opts) => assertCacheEdge(assert, label, beforeDate, afterDate, opts);

  withFullCatalogWorshipEnv(
    {
      data: full,
      dataById: byId,
      hijriDayBuckets: buckets,
      stateOverrides: { showShuruq: false, showAsrFadila: false, showIshaOpt: false },
      stateKeys: ["hijri"]
    },
    () => {
      // 1-3, 5-9. Core daytime/Ghuroob/post-sunset/early-Fajr/bedtime attachment & direct-resolution scenarios
      const t1400 = new Date("2026-06-21T11:00:00Z"); // 14:00 Baghdad
      const t1905 = new Date("2026-06-21T16:05:00Z"); // 19:05 Baghdad (active Ghuroob)
      const t1920 = new Date("2026-06-21T16:20:00Z"); // 19:20 Baghdad (after sunset, before Maghrib)
      const t2000 = new Date("2026-06-21T17:00:00Z"); // 20:00 Baghdad (after Maghrib)
      const t1030 = new Date("2026-06-21T07:30:00Z"); // 10:30 Baghdad (before Dhuhr)
      const ctx1400 = buildContextForTimestamp(t1400);
      const ctx1920 = buildContextForTimestamp(t1920);
      const activeDaytime = new Set(["dhuhr", "asr"]);
      const fajrMs = ctx1400.baseTimes.pt.fajr.getTime();
      const sunsetMs = ctx1400.baseTimes.pt.sunset.getTime();
      const midMs = ctx1400.baseTimes.sunnah.middleOfTheNight.getTime();
      const fajrPlus5 = new Date(fajrMs + 5 * 60000);
      const fajrPlus16 = new Date(fajrMs + 16 * 60000);
      const afterBayn = new Date(fajrMs + 25 * 60000);
      const dhuhrPlus5 = new Date(ctx1400.baseTimes.pt.dhuhr.getTime() + 5 * 60000);
      const asrPlus5 = new Date(ctx1400.baseTimes.pt.asr.getTime() + 5 * 60000);
      const maghribPlus5 = new Date(ctx1400.baseTimes.pt.maghrib.getTime() + 5 * 60000);
      const ishaPlus5 = new Date(ctx1400.baseTimes.pt.isha.getTime() + 5 * 60000);

      for (const id of POST_PRAYER_IDS) {
        const d14 = resolveDeedStationDirect(byId.get(id), ctx1400, false);
        assert(d14.resolvedWindow && activeDaytime.has(d14.resolvedWindow.trigger) && activeDaytime.has(d14.parentStationId), `14:00 direct ID ${id}: expected dhuhr/asr`);
        const d19 = resolveDeedStationDirect(byId.get(id), ctx1920, id === 131 || id === 132 || id === 133);
        assert(d19.resolvedWindow && d19.resolvedWindow.trigger === "maghrib" && TzDate.getCivilDateKey(d19.resolvedWindow.start, BAGHDAD_TZ) === "2026-06-21" && d19.parentStationId === "maghrib", `19:20 direct ID ${id}: expected tonight's maghrib (2026-06-21)`);
      }
      for (const id of DAYTIME_DUAL_PHASE_IDS) {
        const d14 = resolveDeedStationDirect(byId.get(id), ctx1400, false);
        assert(d14.resolvedWindow && t1400 >= d14.resolvedWindow.start && t1400 <= d14.resolvedWindow.end && activeDaytime.has(d14.parentStationId), `14:00 dual-phase ID ${id}: expected active daytime station`);
      }

      const slice1400 = buildSlice(t1400);
      checkAttachments("14:00", slice1400.map, [
        { ids: DAILY_POST_PRAYER_IDS, parent: ["dhuhr", "asr"] },
        { ids: DAILY_PRE_PRAYER_IDS, parent: "asr" },
        { ids: [410], parent: "morning_deeds", standalone: false },
        { ids: [461, ...BEDTIME_ISHA_IDS], parent: "anytime_daily" },
        { ids: [462, 463, 464, 465, 467], parent: "anytime_daily", untimed: true },
        { absent: [543, 405, 406, 407, 39, 391, 396, 397, 398, 399, 400, 412, 425] }
      ]);

      // Active-first sorting check for mafatihTimed stations at 14:00
      let sawNonActive = false;
      for (const st of slice1400.stations.filter(s => !s.isCore && !s.untimed && s.time && s.endTime)) {
        if (!(t1400 >= st.time && t1400 <= st.endTime)) sawNonActive = true;
        else if (sawNonActive) { errors.push(`buildWorshipStations mafatihTimed not sorted active-first: ${st.id}`); break; }
      }

      // 19:05 active Ghuroob: morning-evening deeds must not attach to ended morning stations
      const slice1905 = buildSlice(t1905);
      const endedMorning = new Set(["subh", "morning_deeds"]);
      for (const id of MORNING_EVENING_IDS) {
        const entry = slice1905.map.get(id);
        const parentCore = entry ? getStationById(slice1905.core, entry.parentStationId) : null;
        assert(Boolean(entry) && !endedMorning.has(entry.parentStationId) && Boolean(parentCore) && t1905 <= parentCore.endTime, `19:05 ID ${id}: must attach to active evening station, got ${JSON.stringify(entry?.parentStationId)}`);
        if (GHUROOB_EVENING_IDS.includes(id)) assert(entry?.parentStationId === "ghuroob", `19:05 ID ${id}: expected ghuroob`);
        if (id === 552) assert(entry?.parentStationId === "maghrib", "19:05 ID 552: expected upcoming maghrib");
      }
      checkAttachments("19:05", slice1905.map, [
        { ids: [52, 447], parent: "ghuroob" },
        { absent: [39, 391, 396, 397, 398, 399, 400, 412, 425] }
      ]);

      // 19:20 twilight (after sunset, before Maghrib) & 20:00 post-Maghrib rollover
      const slice1920 = buildSlice(t1920);
      const ghuroob1920 = getStationById(slice1920.core, "ghuroob");
      assert(Boolean(ghuroob1920) && t1920 >= ghuroob1920.time && t1920 <= ghuroob1920.endTime, "19:20: ghuroob core station must stay active until eveningPt.maghrib");
      checkAttachments("19:20", slice1920.map, [
        { ids: [...DAILY_POST_PRAYER_IDS, ...DAILY_PRE_PRAYER_IDS], parent: "maghrib" },
        { ids: [...BEDTIME_ISHA_IDS, 461], parent: "anytime_daily" },
        { ids: [441, 550, 9, 447, 448, 554, 556, 557], parent: "ghuroob", activeAt: t1920 },
        { absent: [39, 391, 396, 397, 398, 399, 400, 412, 425] }
      ]);
      const slice2000 = buildSlice(t2000);
      for (const id of [441, 550]) {
        const st = slice2000.map.get(id);
        const durMins = st ? Math.round((st.endTime.getTime() - st.time.getTime()) / 60000) : -1;
        assert(Boolean(st) && TzDate.getCivilDateKey(st.time, BAGHDAD_TZ) === "2026-06-22" && durMins !== 30, `20:00 sunset->maghrib ID ${id}: expected paired next-day window`);
      }

      // 10:30 daylight hours 5 & 6 -> standalone_timed; Fajr+5m -> bayn removed, morning deeds grouped in morning_deeds
      checkAttachments("10:30", buildSlice(t1030).map, [{ ids: [453, 454], parent: "standalone_timed", standalone: true }]);
      const sliceFajr5 = buildSlice(fajrPlus5);
      assert(!getStationById(sliceFajr5.core, "bayn"), "bayn core station must be completely removed");
      checkAttachments("fajr+5m", sliceFajr5.map, [{ ids: [404, 410], parent: "morning_deeds", standalone: false }]);

      // Cache-key & prayer-period-bucket boundary invalidation table
      for (const [label, b, a, withBucket] of [
        ["Ghuroob", new Date(sunsetMs - 16 * 60000), new Date(sunsetMs - 14 * 60000), true],
        ["Fajr transition", new Date(fajrMs - 5 * 60000), fajrPlus5, false],
        ["Bedtime (mid-25m)", new Date(midMs - 30 * 60000), new Date(midMs - 10 * 60000), false],
        ["Astronomical Isha (showIshaOpt=false)", maghribPlus5, ishaPlus5, true],
        ["Astronomical Asr (showAsrFadila=false)", dhuhrPlus5, asrPlus5, true]
      ]) {
        checkCacheEdge(label, b, a, withBucket ? { baseTimes: ctx1400.baseTimes } : {});
      }

      // Direct window resolution checks (Maghrib->Isha, Dhuhr->Asr, Zawal before, five-prayer sunset end, ID 182 dual, pre-midnight layl->isha, manual nightPrayer=+45m)
      const ctxMag5 = buildContextForTimestamp(maghribPlus5);
      const ctxDhuhr5 = buildContextForTimestamp(dhuhrPlus5);
      for (const id of [106, 181, 552]) {
        const r = resolveDeedStationDirect(byId.get(id), ctxMag5, id === 106 || id === 181);
        assert(r.resolvedWindow && r.resolvedWindow.end.getTime() > r.resolvedWindow.start.getTime() && r.resolvedWindow.end.getTime() === ctxMag5.scheduleCtx.eveningPt.isha.getTime() && r.parentStationId === "maghrib", `Maghrib+5m ID ${id}: expected positive maghrib->isha window on maghrib`);
      }
      for (const id of [150, 6, 442, 429]) {
        const r = resolveDeedStationDirect(byId.get(id), ctxMag5, id === 150);
        assert(r.resolvedWindow && r.resolvedWindow.end.getTime() === ctxMag5.scheduleCtx.eveningPt.isha.getTime(), `end_anchor='isha' ID ${id}: expected astronomical Isha end`);
      }
      for (const id of [4, 439]) {
        const r = resolveDeedStationDirect(byId.get(id), ctxDhuhr5, false);
        assert(r.resolvedWindow && r.resolvedWindow.end.getTime() === ctxDhuhr5.scheduleCtx.dayPt.asr.getTime(), `end_anchor='asr' ID ${id}: expected astronomical Asr end`);
      }
      {
        const r573 = resolveDeedStationDirect(byId.get(573), ctxDhuhr5, false);
        const dMs = ctxDhuhr5.scheduleCtx.pt.dhuhr.getTime();
        assert(r573.resolvedWindow && r573.resolvedWindow.start.getTime() === dMs - 5 * 60000 && r573.resolvedWindow.end.getTime() === dMs + 20 * 60000, "Zawal ID 573: expected dhuhr-5m..dhuhr+20m");
      }
      for (const id of [3, 104]) {
        const r = resolveDeedStationDirect(byId.get(id), ctxDhuhr5, false);
        assert(r.resolvedWindow && r.resolvedWindow.end.getTime() === ctxDhuhr5.scheduleCtx.dayPt.sunset.getTime(), `Five-prayer trigger ID ${id}: expected sunset end`);
      }
      assert(WorshipSchedule.resolveParentStationId( { id: 9999, title: "دعاء قبل النوم", main: "أعمال الليل", type: "أدعية", schedule_mode: "timed", schedule_anchor: "layl", execution_window: { recurrence: "daily", start_anchor: "isha", end_anchor: "midnight", start_offset_mins: 10, end_offset_mins: 0 } }, "timed", "layl", { isTalisman: false, isAntiSihr: false }, false, false, { resolvedWindow: { start: ctx1400.baseTimes.pt.isha, end: ctx1400.baseTimes.sunnah.middleOfTheNight, startAnchor: "isha", endAnchor: "midnight" }, coreStations: ctx1400.coreStations, now: t1400 } ) === "isha", "Pre-midnight window ending at midnight with legacy anchor 'layl' must resolve to 'isha'");
      {
        const m182 = resolveDeedStationDirect(byId.get(182), buildContextForTimestamp(afterBayn), false);
        assert(m182.resolvedWindow?.startAnchor === "fajr" && m182.resolvedWindow?.endAnchor === "sunrise" && m182.parentStationId === "morning_deeds", "ID 182 morning: expected fajr->sunrise on morning_deeds");
        const g182 = resolveDeedStationDirect(byId.get(182), buildContextForTimestamp(t1905), false);
        assert(g182.resolvedWindow?.startAnchor === "sunset" && g182.resolvedWindow?.endAnchor === "maghrib" && g182.parentStationId === "ghuroob", "ID 182 Ghuroob: expected sunset->maghrib on ghuroob");
      }
      {
        const shiftedBase = baghdadTimes(t1400.toISOString(), { ...PrayerTiming.DEFAULT_TIMING_SETTINGS, adjustments: { ...(PrayerTiming.DEFAULT_TIMING_SETTINGS.adjustments || {}), nightPrayer: 45 } });
        const shiftedSchedCtx = WorshipSchedule.resolveScheduleTimeContext({ now: t1400, baseTimes: shiftedBase });
        const shiftedLaylWin = WorshipSchedule.resolveClassifiedWindow("layl", shiftedSchedCtx);
        assert(shiftedLaylWin?.start.getTime() === shiftedSchedCtx.eveningSunnah.nightPrayer.getTime(), "Manual nightPrayer=+45m must shift resolveClassifiedWindow('layl') start");
      }

      // 12. Exact next-transition expiry in worshipCache
      worshipCache.key = ""; worshipCache.stations = null;
      const revBefore = worshipCache.revision || 0;
      buildWorshipStations(dhuhrPlus5);
      assert(isWorshipCacheValid(dhuhrPlus5), "isWorshipCacheValid must return true immediately after buildWorshipStations");
      assert(Number.isFinite(worshipCache.nextTransitionMs) && worshipCache.nextTransitionMs > dhuhrPlus5.getTime(), "worshipCache.nextTransitionMs must be a finite future boundary");
      assert(!isWorshipCacheValid(new Date(worshipCache.nextTransitionMs)), "isWorshipCacheValid must return false at exact nextTransitionMs boundary");
      assert(!Number.isFinite(worshipCache.validFromMs) || !isWorshipCacheValid(new Date(worshipCache.validFromMs - 1)), "isWorshipCacheValid must return false on backward clock jump before validFromMs");
      assert(worshipCache.revision > revBefore, "worshipCache.revision must increment on rebuild");

      // 10, 14, 14b, 15, 18, 20. Table-driven timestamp + Hijri + toggle station-attachment scenarios
      const ramadanBase = baghdadTimes("2026-03-10T21:00:00Z");
      const lastThirdPlus10 = new Date(ramadanBase.sunnah.lastThirdOfTheNight.getTime() + 10 * 60000);
      const saharActiveTime = new Date(ramadanBase.nextFajr.getTime() - 20 * 60000);
      const preFajrDayBase = baghdadTimes("2026-07-21T09:00:00Z");
      const friBase = baghdadTimes("2026-12-18T12:00:00Z");
      const MORNING_OFFSET14_IDS = [50, 52, 306, 447, 448, 549, 551, 552, 553, 554, 556, 557];

      const sliceScenarios = [
        {
          label: "Friday Eve (weekly vs ref_notes)",
          now: new Date("2026-12-17T15:30:00Z"), hijri: { year: 1448, month: 7, day: 8 },
          rules: [
            { ids: [18, 51], parent: "eve_deeds", untimed: false, positiveDur: true },
            { ids: [51], parent: "eve_deeds", isWeekly: true, isOccasion: false, tier: 3 },
            { absent: [17, 394] }
          ]
        },
        {
          label: "15 Sha'ban Eve (annual overrides weekly)",
          now: new Date("2027-01-22T16:30:00Z"), hijri: { year: 1448, month: 8, day: 15 },
          rules: [{ ids: [51], parent: "eve_deeds", isOccasion: true, tier: 1 }]
        },
        {
          label: "Ordinary Friday Day (ID 304 weekly)",
          now: new Date("2026-12-18T07:00:00Z"), hijri: { year: 1448, month: 7, day: 8 },
          rules: [{ ids: [304], parent: "standalone_timed", isWeekly: true, isOccasion: false, tier: 3 }]
        },
        {
          label: "1 Shawwal Day (ID 304 annual)",
          now: new Date("2027-03-09T07:00:00Z"), hijri: { year: 1448, month: 10, day: 1 },
          rules: [{ ids: [304], parent: "standalone_timed", isOccasion: true, tier: 1 }]
        },
        {
          label: "Ramadan Fajr-20m (Sahar)",
          now: saharActiveTime, hijri: { year: 1447, month: 9, day: 21 },
          rules: [{ ids: [140, 141, 142, 144, 145], parent: "sahar" }]
        },
        {
          label: "Pre-Fajr (Fajr-10m)",
          now: new Date(preFajrDayBase.pt.fajr.getTime() - 10 * 60000), hijri: { year: 1448, month: 2, day: 6 },
          rules: [{ ids: [408, 571, 572], parent: "subh" }]
        },
        {
          label: "Pre-Fajr (Fajr-3m non-Ramadan)",
          now: new Date(preFajrDayBase.pt.fajr.getTime() - 3 * 60000), hijri: { year: 1448, month: 2, day: 6 },
          rules: [{ ids: [408, 571, 572], parent: "subh" }],
          check: () => {
            const f = WorshipSchedule.filterWorshipSchedule(worshipCache.coreStations || [], worshipCache.groupedMafatih || null, worshipCache.anytimeDeeds || [], WorshipSchedule.DEFAULT_TIMER_FILTERS);
            assert(!f.coreStations.some(s => s && s.id === "sahar"), "Pre-Fajr (non-Ramadan): filterWorshipSchedule must hide empty 'sahar'");
          }
        },
        {
          label: "Pre-Maghrib (Maghrib-3m)",
          now: new Date(preFajrDayBase.pt.maghrib.getTime() - 3 * 60000), hijri: { year: 1448, month: 2, day: 6 },
          rules: [{ ids: [408, 571, 572], parent: "maghrib" }]
        },
        {
          label: "Pre-Asr (Asr-3m, showAsrFadila=true)",
          now: new Date(preFajrDayBase.pt.asr.getTime() - 3 * 60000), hijri: { year: 1448, month: 2, day: 6 }, showAsrFadila: true,
          rules: [{ ids: [408, 571, 572], parent: "asr" }]
        },
        {
          label: "Pre-Isha (Isha-3m, showIshaOpt=true)",
          now: new Date(preFajrDayBase.pt.isha.getTime() - 3 * 60000), hijri: { year: 1448, month: 2, day: 6 }, showAsrFadila: false, showIshaOpt: true,
          rules: [{ ids: [408, 571, 572], parent: "isha" }]
        },
        {
          label: "Shared post-prayer Asr+20m (showAsrFadila=true)",
          now: new Date(ctx1400.baseTimes.pt.asr.getTime() + 20 * 60000), hijri: { year: 1447, month: 9, day: 10 }, showAsrFadila: true, showIshaOpt: true,
          rules: [{ ids: [413, 424, 436, 437], parent: "asr" }, { absent: [438] }],
          check: () => {
            const grouped = worshipCache.groupedMafatih || new Map();
            const everyPrayerIds = [408, 571, 572, 577, 3, 413, 415, 416, 417, 418, 419, 420, 421, 423, 424, 427, 436, 437, 574, 575];
            for (const prayerId of ["subh", "dhuhr", "asr", "maghrib", "isha"]) {
              const drawerIds = new Set((grouped.get(prayerId) || []).map(d => d?.rawItem?.id));
              for (const reqId of everyPrayerIds) {
                assert(drawerIds.has(reqId), `Every-prayer deed #${reqId} must be attached to ${prayerId} drawer`);
              }
              assert(!drawerIds.has(438), `ID 438 must be absent from ${prayerId} drawer`);
              assert(!drawerIds.has(503), `ID 503 (صلاة الوصية) must be absent from ${prayerId} drawer`);
            }
            const standalone503 = (worshipCache.standaloneTimedDeeds || []).find(d => d?.id === "m-503");
            assert(Boolean(standalone503), "ID 503 (صلاة الوصية) must be extracted as a standalone timed station");
            assert(WorshipSchedule.getStationFilterCategory(standalone503) === "nawafil", `m-503 must be classified as 'nawafil', got ${JSON.stringify(WorshipSchedule.getStationFilterCategory(standalone503))}`);
            const combined = [...(worshipCache.coreStations || []), ...(worshipCache.standaloneTimedDeeds || [])];
            const filteredDefault = WorshipSchedule.filterWorshipSchedule(combined, grouped, worshipCache.anytimeDeeds || [], { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nawafil: false, adhkar: true });
            assert(!filteredDefault.coreStations.some(s => s?.id === "m-503"), "m-503 must be hidden under default filters (nawafil: false, adhkar: true)");
            const filteredNawafilOnly = WorshipSchedule.filterWorshipSchedule(combined, grouped, worshipCache.anytimeDeeds || [], { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nawafil: true, adhkar: false });
            assert(filteredNawafilOnly.coreStations.some(s => s?.id === "m-503"), "m-503 must be visible under nawafil-only filters (nawafil: true, adhkar: false)");
            const filtered = WorshipSchedule.filterWorshipSchedule(combined, grouped, worshipCache.anytimeDeeds || [], { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nawafil: true });
            const part = WorshipSchedule.partitionStations(new Date(ctx1400.baseTimes.pt.isha.getTime() + 20 * 60000), filtered.coreStations);
            const merged = WorshipSchedule.mergeNawafilIntoPrayerSections(part);
            assert(merged.stationModeById.get("m-503") === "ended", "After Isha, m-503 must preserve individual 'ended' timing state");
            const activeBlocks = WorshipSchedule.groupSectionStations(merged.activeNow);
            const maghribBlock = activeBlocks.find(b => b.type === "prayer-group" && b.prayer?.id === "maghrib");
            const postIds = (maghribBlock?.postAssociated || []).map(s => s.id);
            assert(postIds.includes("nafila_maghrib") && postIds.includes("m-503") && postIds.indexOf("m-503") > postIds.indexOf("nafila_maghrib"), `m-503 must appear inside maghrib prayer-group after nafila_maghrib (got ${JSON.stringify(postIds)})`);
          }
        },
        {
          label: "Shared post-prayer Isha+20m (showIshaOpt=true)",
          now: new Date(ctx1400.baseTimes.pt.isha.getTime() + 20 * 60000), hijri: { year: 1447, month: 9, day: 10 }, showAsrFadila: true, showIshaOpt: true,
          rules: [{ ids: [413, 424, 436, 437], parent: "isha" }, { absent: [438] }]
        },
        {
          label: "Friday sunset-10m Dua al-Asharat (ID 52)",
          now: new Date(friBase.pt.sunset.getTime() - 10 * 60000), hijri: { year: 1448, month: 7, day: 8 }, showAsrFadila: false, showIshaOpt: false,
          rules: [{ ids: [52], parent: "ghuroob" }]
        },
        {
          label: "Fajr+5m (12-5 Dhu al-Hijjah)",
          now: fajrPlus5, hijri: { year: 1448, month: 12, day: 5 },
          rules: [
            { ids: [433], parent: "subh", triggerPos: "after" }, { ids: [408], parent: "subh" },
            { ids: [9, 404, 410, 182, ...MORNING_OFFSET14_IDS], parent: "morning_deeds", standalone: false }
          ],
          check: sl => {
            const morningIds = new Set((worshipCache.groupedMafatih.get("morning_deeds") || []).map(d => d?.rawItem?.id));
            const standaloneIds = new Set((sl.standaloneTimed || []).map(d => d?.rawItem?.id));
            const anytimeIds = new Set((worshipCache.anytimeDeeds || []).map(d => d?.rawItem?.id));
            for (const id of [9, 404, 410, 182, ...MORNING_OFFSET14_IDS]) {
              assert(morningIds.has(id), `Fajr+5m: morning_deeds drawer must include ID ${id}`);
              assert(!standaloneIds.has(id), `Fajr+5m: ID ${id} in morning_deeds must not duplicate as standalone_timed`);
              assert(!anytimeIds.has(id), `Fajr+5m: ID ${id} in morning_deeds must not duplicate in anytimeDeeds`);
            }
          }
        },
        {
          label: "Fajr+16m (12-5 Dhu al-Hijjah)",
          now: fajrPlus16, hijri: { year: 1448, month: 12, day: 5 },
          rules: [{ ids: [433], parent: "subh", triggerPos: "after" }, { ids: [9, 404, 410, 182, ...MORNING_OFFSET14_IDS], parent: "morning_deeds", standalone: false }]
        },
        {
          label: "Fajr+25m (12-5 Dhu al-Hijjah)",
          now: afterBayn, hijri: { year: 1448, month: 12, day: 5 },
          rules: [{ ids: [433], parent: "subh", triggerPos: "after" }, { ids: [9, 404, 410, 182, ...MORNING_OFFSET14_IDS], parent: "morning_deeds", standalone: false }]
        }
      ];

      for (const sc of sliceScenarios) {
        const sl = buildSlice(sc.now, sc);
        checkAttachments(sc.label, sl.map, sc.rules);
        if (sc.check) sc.check(sl);
      }

      // 21. Multi-window non-phase drawer fan-out & strict single-phase isolation for phase-tagged occasions
      {
        const FRI_MULTI_MORNING_IDS = [9, 52, 447, 448, 552, 554, 556, 557];
        const FRI_MULTI_GHUROOB_IDS = [9, 52, 447, 448, 554, 556, 557];
        const friStamps = [
          ["Fri 05:35", "2026-12-18T02:35:00Z"],
          ["Fri 09:00", "2026-12-18T06:00:00Z"],
          ["Fri 15:10", "2026-12-18T12:10:00Z"],
          ["Fri 16:55", "2026-12-18T13:55:00Z"],
          ["Fri 17:35", "2026-12-18T14:35:00Z"],
          ["Fri 20:00", "2026-12-18T17:00:00Z"]
        ];
        for (const [lbl, iso] of friStamps) {
          const sl = buildSlice(new Date(iso), { hijri: { year: 1448, month: 7, day: 8 }, showAsrFadila: true, showIshaOpt: false });
          const timedIds = sl.stations.filter(s => !s.isCore && !s.untimed).map(s => s?.rawItem?.id).filter(Boolean);
          assert(new Set(timedIds).size === timedIds.length, `${lbl}: mafatihTimed must keep strictly 1 canonical entry per deed`);
          const gMorning = new Set((worshipCache.groupedMafatih.get("morning_deeds") || []).map(d => d?.rawItem?.id));
          const gGhuroob = new Set((worshipCache.groupedMafatih.get("ghuroob") || []).map(d => d?.rawItem?.id));
          const gMaghrib = new Set((worshipCache.groupedMafatih.get("maghrib") || []).map(d => d?.rawItem?.id));
          const gAsr = new Set((worshipCache.groupedMafatih.get("asr") || []).map(d => d?.rawItem?.id));
          for (const id of FRI_MULTI_MORNING_IDS) {
            assert(gMorning.has(id), `${lbl}: morning_deeds drawer must retain multi-window deed #${id}`);
          }
          for (const id of FRI_MULTI_GHUROOB_IDS) {
            assert(gGhuroob.has(id), `${lbl}: ghuroob drawer must retain multi-window deed #${id}`);
          }
          assert(gMaghrib.has(552), `${lbl}: maghrib drawer must retain multi-window deed #552`);
          if (lbl !== "Fri 17:35" && lbl !== "Fri 20:00") {
            assert(gAsr.has(52), `${lbl}: Friday asr drawer must retain Dua al-Asharat #52`);
          }
        }
        // Non-Friday (Sunday 2026-06-21): #52 must be in morning_deeds & ghuroob only, never in asr
        buildSlice(t1400, { showAsrFadila: true, showIshaOpt: false });
        assert((worshipCache.groupedMafatih.get("morning_deeds") || []).some(d => d?.rawItem?.id === 52), "Non-Friday: #52 must appear in morning_deeds drawer");
        assert((worshipCache.groupedMafatih.get("ghuroob") || []).some(d => d?.rawItem?.id === 52), "Non-Friday: #52 must appear in ghuroob drawer");
        assert(!(worshipCache.groupedMafatih.get("asr") || []).some(d => d?.rawItem?.id === 52), "Non-Friday: #52 must NOT appear in asr drawer");

        // 5 Dhul-Hijjah: #182 must appear in both morning_deeds and ghuroob across morning, midday, and Ghuroob
        for (const [lbl, dt] of [["5 Dhul-Hijjah Fajr+5m", fajrPlus5], ["5 Dhul-Hijjah 14:00", t1400], ["5 Dhul-Hijjah 19:05", t1905]]) {
          buildSlice(dt, { hijri: { year: 1448, month: 12, day: 5 } });
          assert((worshipCache.groupedMafatih.get("morning_deeds") || []).some(d => d?.rawItem?.id === 182), `${lbl}: #182 must appear in morning_deeds drawer`);
          assert((worshipCache.groupedMafatih.get("ghuroob") || []).some(d => d?.rawItem?.id === 182), `${lbl}: #182 must appear in ghuroob drawer`);
        }

        // Phase-tagged occasion deeds (without prayer_triggers) must remain strictly single-phase (never fan out across day/night drawers)
        const phaseTaggedIds = new Set(
          [...byId.values()]
            .filter(it => Array.isArray(it?.execution_window?.windows) && !(Array.isArray(it.execution_window.prayer_triggers) && it.execution_window.prayer_triggers.length > 1) && it.execution_window.windows.some(w => w && (w.phase === "day" || w.phase === "night")))
            .map(it => it.id)
        );
        assert(phaseTaggedIds.size >= 19, `Expected >=19 non-trigger phase-tagged execution_window.windows deeds, got ${phaseTaggedIds.size}`);
        for (const [lbl, dt, hijri] of [
          ["15 Sha'ban Eve", new Date("2027-01-22T16:30:00Z"), { year: 1448, month: 8, day: 15 }],
          ["15 Sha'ban Day", new Date("2027-01-23T09:00:00Z"), { year: 1448, month: 8, day: 15 }],
          ["23 Ramadan Eve", new Date("2026-03-11T17:00:00Z"), { year: 1447, month: 9, day: 23 }]
        ]) {
          buildSlice(dt, { hijri });
          const counts = new Map();
          for (const [, list] of worshipCache.groupedMafatih.entries()) {
            for (const entry of list) {
              const id = entry?.rawItem?.id;
              if (phaseTaggedIds.has(id)) counts.set(id, (counts.get(id) || 0) + 1);
            }
          }
          for (const [id, cnt] of counts.entries()) {
            assert(cnt === 1, `${lbl}: phase-tagged occasion deed #${id} must not fan out across drawers (attached ${cnt} times)`);
          }
        }
      }
      state.showAsrFadila = false; state.showIshaOpt = false;
      checkAttachments("14:00 Subh/Morning", slice1400.map, [{ ids: [433], parent: "subh", triggerPos: "after" }, { ids: [404, 410], parent: "morning_deeds", standalone: false }]);
      for (const id of [52, 447]) {
        const item = byId.get(id);
        assert(WorshipSchedule.resolveParentStationId(item, "timed", "fajr", classifyWorshipItem(item), false, false) === "morning_deeds", `Direct fajr resolveParentStationId ID ${id}: expected 'morning_deeds'`);
      }

      // Ramadan last_third+10m: Sahar deeds must attach to an active visible parent (not nightPrayer/nawafil)
      const ramLastThird = buildSlice(lastThirdPlus10, { hijri: { year: 1447, month: 9, day: 21 } });
      for (const id of [140, 141, 142, 144, 145]) {
        const st = ramLastThird.map.get(id);
        const parentCore = st ? getStationById(ramLastThird.core, st.parentStationId) : null;
        const parentCat = parentCore ? WorshipSchedule.getStationFilterCategory(parentCore) : null;
        assert(Boolean(st) && Boolean(parentCore) && lastThirdPlus10 >= parentCore.time && lastThirdPlus10 <= parentCore.endTime && parentCat !== "nightPrayer" && parentCat !== "nawafil", `Ramadan last_third+10m ID ${id}: expected active visible parent`);
      }

      // 18-19. Dual-phase sunrise occasions + showShuruq=true checks (m-304, m-9, 207, 257, 258, 259, 261, 262)
      const dualPhaseSunriseCases = [
        { id: 207, hijri: { year: 1448, month: 5, day: 1 }, dayNoonUtc: "2026-10-12T09:00:00Z", dayNow: new Date("2026-10-12T07:00:00Z") },
        { id: 257, hijri: { year: 1448, month: 7, day: 1 }, dayNoonUtc: "2026-12-11T09:00:00Z", dayNow: new Date("2026-12-11T07:00:00Z") },
        { id: 258, hijri: { year: 1448, month: 7, day: 15 }, dayNoonUtc: "2026-12-25T09:00:00Z", dayNow: new Date("2026-12-25T07:00:00Z") },
        { id: 259, hijri: { year: 1448, month: 8, day: 15 }, dayNoonUtc: "2027-01-23T09:00:00Z", dayNow: new Date("2027-01-23T07:00:00Z") },
        { id: 261, hijri: { year: 1448, month: 10, day: 1 }, dayNoonUtc: "2027-03-09T09:00:00Z", dayNow: new Date("2027-03-09T07:00:00Z") },
        { id: 262, hijri: { year: 1448, month: 12, day: 9 }, dayNoonUtc: "2027-05-15T09:00:00Z", dayNow: new Date("2027-05-15T07:00:00Z") }
      ];
      const dualPhaseEveNow = new Date("2026-07-01T16:30:00Z");
      for (const tc of dualPhaseSunriseCases) {
        checkAttachments(`Dual-phase day ID ${tc.id}`, buildSlice(tc.dayNow, { hijri: tc.hijri }).map, [{ ids: [tc.id], parent: "anytime_daily", untimed: true }]);
        checkAttachments(`Dual-phase eve ID ${tc.id}`, buildSlice(dualPhaseEveNow, { hijri: addHijriDays(tc.hijri, -1) }).map, [{ ids: [tc.id], parent: "eve_deeds", untimed: false }]);
      }

      const shuruqCases = [
        { id: 304, hijri: { year: 1448, month: 7, day: 8 }, dayNoonUtc: "2026-12-18T09:00:00Z", rule: { ids: [304], parent: "standalone_timed", standalone: true } },
        ...dualPhaseSunriseCases.map(tc => ({ ...tc, rule: { ids: [tc.id], parent: "anytime_daily", untimed: true } }))
      ];
      for (const sc of shuruqCases) {
        const db = baghdadTimes(sc.dayNoonUtc);
        for (const [cpLabel, cpTime] of [
          ["shuruq", new Date(db.pt.sunrise.getTime() + 30 * 60000)],
          ["mid-morning", new Date(db.pt.sunrise.getTime() + 120 * 60000)],
          ["dhuhr", new Date(db.pt.dhuhr.getTime() + 20 * 60000)],
          ["asr", new Date(db.pt.asr.getTime() + 20 * 60000)]
        ]) {
          const sl = buildSlice(cpTime, { hijri: sc.hijri, showShuruq: true, showAsrFadila: true });
          checkAttachments(`showShuruq=true ${cpLabel} ID ${sc.id}`, sl.map, [sc.rule]);
          assert(!(worshipCache.groupedMafatih.get("morning_deeds") || []).some(d => d?.rawItem?.id === sc.id), `showShuruq=true ${cpLabel} ID ${sc.id}: must not attach to morning_deeds`);
        }
      }
      const morningShuruqDay = baghdadTimes("2026-06-21T09:00:00Z");
      for (const minsAfterSunrise of [5, 10, 20]) {
        const m9Now = new Date(morningShuruqDay.pt.sunrise.getTime() + minsAfterSunrise * 60000);
        const ctxM9 = buildContextForTimestamp(m9Now, true);
        assert(ctxM9.coreStations.some(st => st?.id === "morning_deeds"), `showShuruq=true sunrise+${minsAfterSunrise}m: morning_deeds must exist`);
        assert(resolveDeedStationDirect(byId.get(9), ctxM9, false, true).parentStationId === "morning_deeds", `showShuruq=true direct ID 9 at sunrise+${minsAfterSunrise}m: expected 'morning_deeds'`);
        const slM9 = buildSlice(m9Now, { hijri: { year: 1448, month: 1, day: 6 }, showShuruq: true });
        checkAttachments(`showShuruq=true sunrise+${minsAfterSunrise}m`, slM9.map, [{ ids: [9], parent: "morning_deeds", standalone: false, activeAt: m9Now }]);
        const partM9 = WorshipSchedule.partitionStations(m9Now, [...slM9.core, ...slM9.standaloneTimed]);
        assert(partM9.activeNow.some(st => st?.id === "morning_deeds"), `showShuruq=true sunrise+${minsAfterSunrise}m: morning_deeds must remain active while ID 9 is active`);
        assert(!slM9.standaloneTimed.some(st => st?.rawItem?.id === 9), `showShuruq=true sunrise+${minsAfterSunrise}m: ID 9 must not duplicate as standalone_timed`);
      }
      // 20b. Prayer-first active tiering: subh ranks ahead of morning_deeds at fajr+20m (regular day & 5 Dhu al-Hijjah)
      for (const [label, hijri] of [["regular day", { year: 1448, month: 1, day: 6 }], ["5 Dhu al-Hijjah", { year: 1448, month: 12, day: 5 }]]) {
        const fajr20 = new Date(morningShuruqDay.pt.fajr.getTime() + 20 * 60000);
        const slFajr = buildSlice(fajr20, { hijri, showShuruq: false });
        const { activeNow } = WorshipSchedule.partitionStations(fajr20, [...slFajr.core, ...slFajr.standaloneTimed]);
        const subhIdx = activeNow.findIndex(st => st?.id === "subh");
        const morningIdx = activeNow.findIndex(st => st?.id === "morning_deeds");
        assert(subhIdx === 0, `Prayer-first active tiering (${label}, fajr+20m): expected subh at index 0, got ${subhIdx}`);
        assert(morningIdx > subhIdx, `Prayer-first active tiering (${label}, fajr+20m): morning_deeds must follow subh (subh=${subhIdx}, morning_deeds=${morningIdx})`);
      }
      for (const id of [304, 207]) {
        const item = byId.get(id);
        assert(WorshipSchedule.resolveParentStationId(item, "timed", "sunrise", classifyWorshipItem(item), true, false) === "standalone_timed", `showShuruq=true no-opts ID ${id}: expected 'standalone_timed'`);
      }
      assert(WorshipSchedule.resolveParentStationId({ id: 9998, title: "ذكر عند الشروق", main: "أذكار الصباح", type: "أذكار" }, "timed", "sunrise", { isTalisman: false, isAntiSihr: false }, true, false) === "shuruq", "showShuruq=true classified-only sunrise deed: expected 'shuruq'");
      state.showShuruq = false; state.showAsrFadila = false;

      // 21. 365-day simulation: zero non-prayer deeds in subh across fajr+5m, fajr+16m, fajr+25m
      const simStart = new Date("2026-06-17T09:00:00Z");
      let simHijri = { year: 1448, month: 1, day: 1 };
      let nonPrayerSubhLeaks = 0;
      const leakSamples = [];
      for (let dayIdx = 0; dayIdx < 365; dayIdx++) {
        const dayPt = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, new Date(simStart.getTime() + dayIdx * 86400000), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ }).pt;
        state.hijri = { ...simHijri };
        for (const offsetMins of [5, 16, 25]) {
          worshipCache.key = "";
          buildWorshipStations(new Date(dayPt.fajr.getTime() + offsetMins * 60000));
          for (const deed of worshipCache.groupedMafatih.get("subh") || []) {
            const ew = deed.rawItem?.execution_window;
            const hasFajrTrig = Boolean(ew && Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.includes("fajr"));
            if (!hasFajrTrig && !WorshipSchedule.normArSafe(deed.name || "").includes("تعقيب صلاه الصبح")) {
              nonPrayerSubhLeaks++;
              if (leakSamples.length < 5) leakSamples.push(`day ${dayIdx} (${simHijri.month}-${simHijri.day}) fajr+${offsetMins}m ID ${deed.rawItem?.id}`);
            }
          }
        }
        simHijri = addHijriDays(simHijri, 1);
      }
      assert(nonPrayerSubhLeaks === 0, `365-day Subh simulation found ${nonPrayerSubhLeaks} non-prayer leaks (${leakSamples.join(", ")})`);

      // 22. Friday Dua al-Simat (ID 53) stays attached to ghuroob (never nafila_asr) across -65m..-5m before sunset
      const simatFriBase = baghdadTimes("2026-01-02T12:00:00Z");
      const simatFilterCases = [
        { label: "DEFAULT_TIMER_FILTERS", filters: WorshipSchedule.DEFAULT_TIMER_FILTERS },
        { label: "nawafil=true", filters: { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nawafil: true } }
      ];
      for (const offsetMins of [-65, -55, -45, -30, -20, -14, -5]) {
        const sl = buildSlice(new Date(simatFriBase.pt.sunset.getTime() + offsetMins * 60000), { hijri: { year: 1447, month: 7, day: 12 } });
        checkAttachments(`Friday Simat sunset${offsetMins}m`, sl.map, [{ ids: [53], parent: "ghuroob" }]);
        assert(!(worshipCache.groupedMafatih.get("nafila_asr") || []).some(d => d?.rawItem?.id === 53), `Simat sunset${offsetMins}m: must never map to 'nafila_asr'`);
        for (const fc of simatFilterCases) {
          const filtered = WorshipSchedule.filterWorshipSchedule(worshipCache.coreStations || [], worshipCache.groupedMafatih || null, worshipCache.anytimeDeeds || [], fc.filters);
          assert(filtered.coreStations.some(st => st?.id === "ghuroob") && (filtered.groupedMafatih.get("ghuroob") || []).some(d => d?.rawItem?.id === 53), `Simat sunset${offsetMins}m (${fc.label}): expected visible in 'ghuroob'`);
          assert(!(filtered.groupedMafatih.get("nafila_asr") || []).some(d => d?.rawItem?.id === 53), `Simat sunset${offsetMins}m (${fc.label}): must not appear under 'nafila_asr'`);
        }
      }

      // 23. Split worshipCache: flipping showShuruq/showAsrFadila/showIshaOpt reuses dailyBase (0 lookupDayBucketIds calls) with exact parity to cold runs
      const toMsOrNull = d => (d instanceof Date && !Number.isNaN(d.getTime()) ? d.getTime() : null);
      const snapshotProjection = (stations) => JSON.stringify({
        key: worshipCache.key, validFromMs: worshipCache.validFromMs, nextTransitionMs: worshipCache.nextTransitionMs,
        coreStations: (worshipCache.coreStations || []).map(st => ({ id: st.id, name: st.name, time: toMsOrNull(st.time), endTime: toMsOrNull(st.endTime), fadilaEnd: toMsOrNull(st.fadilaEnd) })),
        stations: stations.map(st => ({ id: st.id, parentStationId: st.parentStationId ?? null, isStandaloneTimed: Boolean(st.isStandaloneTimed), untimed: Boolean(st.untimed), scheduleAnchor: st.scheduleAnchor ?? null, time: toMsOrNull(st.time), endTime: toMsOrNull(st.endTime) })),
        groupedMafatih: Array.from((worshipCache.groupedMafatih || new Map()).entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([k, list]) => [k, list.map(d => `${d.id}@${toMsOrNull(d.time)}:${toMsOrNull(d.endTime)}`)]),
        standaloneTimedDeeds: (worshipCache.standaloneTimedDeeds || []).map(d => `${d.id}@${toMsOrNull(d.time)}:${toMsOrNull(d.endTime)}`),
        anytimeDeeds: (worshipCache.anytimeDeeds || []).map(d => d.id),
        alertSpecials: worshipCache.alertSpecials || null
      });
      const toggleCombos = [0, 1, 2, 3, 4, 5, 6, 7].map(m => ({ showShuruq: Boolean(m & 4), showAsrFadila: Boolean(m & 2), showIshaOpt: Boolean(m & 1) }));
      const parityDayBase = baghdadTimes("2026-12-18T09:00:00Z");
      const paritySlices = [
        ["shuruq+20m", new Date(parityDayBase.pt.sunrise.getTime() + 20 * 60000)],
        ["asr-10m", new Date(parityDayBase.pt.asr.getTime() - 10 * 60000)],
        ["asr+20m", new Date(parityDayBase.pt.asr.getTime() + 20 * 60000)],
        ["isha+20m", new Date(parityDayBase.pt.isha.getTime() + 20 * 60000)]
      ];
      const origLookupDayBucketIds = WorshipSchedule.lookupDayBucketIds;
      try {
        for (const [label, now] of paritySlices) {
          const hijri = { year: 1448, month: 7, day: 8 };
          state.hijri = { ...hijri };
          const coldSnapshots = toggleCombos.map(c => {
            Object.assign(state, c);
            coreHooks.invalidateWorshipCache();
            assert(worshipCache.dailyBase === null && worshipCache.dailyBaseKey === null, `Split cache ${label}: invalidateWorshipCache must clear dailyBase`);
            return snapshotProjection(buildWorshipStations(now));
          });
          let lookupCalls = 0;
          WorshipSchedule.lookupDayBucketIds = function (...args) { lookupCalls++; return origLookupDayBucketIds.apply(this, args); };
          Object.assign(state, toggleCombos[0]);
          coreHooks.invalidateWorshipCache();
          buildWorshipStations(now);
          const seededDailyBase = worshipCache.dailyBase;
          const seededDailyBaseKey = worshipCache.dailyBaseKey;
          assert(Boolean(seededDailyBase) && lookupCalls > 0, `Split cache ${label}: cold build should populate dailyBase`);
          lookupCalls = 0;
          for (const ci of [1, 2, 3, 4, 5, 6, 7, 0]) {
            Object.assign(state, toggleCombos[ci]);
            assert(!isWorshipCacheValid(now), `Split cache ${label} combo ${ci}: must invalidate after toggle change`);
            const revPrev = worshipCache.revision;
            const warmStations = buildWorshipStations(now);
            assert(worshipCache.revision === revPrev + 1 && isWorshipCacheValid(now) && lookupCalls === 0 && worshipCache.dailyBase === seededDailyBase && worshipCache.dailyBaseKey === seededDailyBaseKey, `Split cache ${label} combo ${ci}: toggle flip must reuse dailyBase & bump revision`);
            assert(snapshotProjection(warmStations) === coldSnapshots[ci], `Split cache ${label} combo ${ci}: warm projection diverged from cold build`);
          }
          const revPrev = worshipCache.revision;
          worshipCache.key = ""; lookupCalls = 0;
          buildWorshipStations(now);
          assert(worshipCache.revision === revPrev + 1 && lookupCalls === 0 && worshipCache.dailyBase === seededDailyBase, `Split cache ${label}: clearing key must reuse dailyBase`);
          state.hijri = addHijriDays(hijri, 1);
          buildWorshipStations(now);
          assert(lookupCalls > 0 && worshipCache.dailyBase !== seededDailyBase, `Split cache ${label}: changing state.hijri must rebuild dailyBase`);
          WorshipSchedule.lookupDayBucketIds = origLookupDayBucketIds;
        }
      } finally {
        WorshipSchedule.lookupDayBucketIds = origLookupDayBucketIds;
        state.showShuruq = false; state.showAsrFadila = false; state.showIshaOpt = false;
      }

      // 24. Unconditional daily-base phase expiry boundaries (Iftar grace, twilight, midnight catchup) & post-midnight Maghrib/Iftar grace
      const prevCalcSettings = state.calcSettings;
      const prevHijri = state.hijri;
      try {
        const IFTAR_GRACE_MS = 20 * 60000;
        const sunEveningProbe = new Date("2026-05-03T18:00:00Z");
        for (const [label, settings] of [
          ["default", PrayerTiming.DEFAULT_TIMING_SETTINGS],
          ["isha-35m", { ...PrayerTiming.DEFAULT_TIMING_SETTINGS, adjustments: { ...PrayerTiming.DEFAULT_TIMING_SETTINGS.adjustments, isha: -35 } }]
        ]) {
          state.calcSettings = settings; state.hijri = null; coreHooks.invalidateWorshipCache();
          const dayBase = baghdadTimes(sunEveningProbe.toISOString(), settings);
          const sMs = dayBase.pt.sunset.getTime();
          const mMs = dayBase.pt.maghrib.getTime();
          const inGrace = new Date(mMs + 5 * 60000);
          const graceEndPlus1 = new Date(mMs + IFTAR_GRACE_MS + 1);
          const postGrace = new Date(mMs + 25 * 60000);

          const stInGrace = buildWorshipStations(inGrace);
          assert(!stInGrace.some(s => s.id === "imsak" || s.id === "iftar"), `Iftar grace (${label}): must not show Monday fasting stations yet`);
          assert(worshipCache.nextTransitionMs <= mMs + IFTAR_GRACE_MS + 1 && !isWorshipCacheValid(graceEndPlus1) && getWorshipCacheKey(inGrace) !== getWorshipCacheKey(graceEndPlus1), `Iftar grace (${label}): must expire at maghrib+20m+1ms`);
          const stAfterGrace = buildWorshipStations(graceEndPlus1);
          assert(stAfterGrace.some(s => s.id === "imsak") && stAfterGrace.some(s => s.id === "iftar"), `Iftar grace (${label}): must surface Monday imsak & iftar after expiry`);
          buildWorshipStations(postGrace);
          assert(worshipCache.validFromMs >= mMs + IFTAR_GRACE_MS + 1 && !isWorshipCacheValid(inGrace), `Iftar grace (${label}): backward jump into grace must invalidate`);

          const inTwilight = new Date(sMs + Math.floor((mMs - sMs) / 2));
          const afterMaghrib1ms = new Date(mMs + 1);
          coreHooks.invalidateWorshipCache();
          buildWorshipStations(inTwilight);
          assert(worshipCache.nextTransitionMs <= mMs + 1 && !isWorshipCacheValid(afterMaghrib1ms) && getWorshipCacheKey(inTwilight) !== getWorshipCacheKey(afterMaghrib1ms), `Twilight (${label}): must expire at maghrib+1ms`);
          buildWorshipStations(inGrace);
          assert(worshipCache.validFromMs >= mMs + 1 && !isWorshipCacheValid(inTwilight), `Twilight (${label}): backward jump into twilight must invalidate`);
        }

        // 24c-24d: Pre-Fajr midnight catchup (Madrid) + post-midnight Maghrib/Iftar grace (Anchorage, Reykjavik, Vigo)
        const prevCoords = state.coords;
        const prevTz = state.cityTimeZone;
        const prevLocation = state.location;
        const prevAlertPrefs = state.alertPrefs;
        const prevTimerFilters = state.timerFilters;
        const prevBuckets = state.hijriDayBuckets;
        const prevSchedule = state.calendarSchedule;
        try {
          const madridCoords = { lat: 40.4168, lng: -3.7038 };
          state.coords = madridCoords; state.cityTimeZone = "Europe/Madrid"; state.calcSettings = PrayerTiming.DEFAULT_TIMING_SETTINGS; state.hijri = null;
          coreHooks.invalidateWorshipCache();
          const preFajrProbe = new Date("2026-06-21T01:00:00Z");
          const preFajrBase = PrayerTiming.computePrayerTimes(madridCoords, preFajrProbe, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: "Europe/Madrid" });
          const prevEvBase = PrayerTiming.computePrayerTimes(madridCoords, PrayerTiming.shiftCalendarDate(preFajrProbe, -1, "Europe/Madrid"), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: "Europe/Madrid" });
          const ongoingMid = PrayerTiming.computeNightBoundaries(prevEvBase.pt.sunset, preFajrBase.pt.fajr).middleOfTheNight;
          const inMidCatchup = new Date(ongoingMid.getTime() + 60000);
          const afterMidCatchup = new Date(ongoingMid.getTime() + ALERT_CATCHUP_MS + 1);
          buildWorshipStations(inMidCatchup);
          assert(worshipCache.nextTransitionMs <= ongoingMid.getTime() + ALERT_CATCHUP_MS + 1 && !isWorshipCacheValid(afterMidCatchup) && getWorshipCacheKey(inMidCatchup) !== getWorshipCacheKey(afterMidCatchup), "Midnight catchup: must expire at midnight+ALERT_CATCHUP_MS+1");

          state.alertPrefs = { enabled: true, preAlertMinutes: 10, fajr: true, shuruq: false, dhuhr: true, asr: false, maghrib: true, isha: false, imsak: true, iftar: true, midnight: false, nightPrayer: false, extraStations: false, hijriOccasions: false };
          state.timerFilters = { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, fastObligatory: true, fastRecommended: true };

          const postMidnightCases = [
            { label: "Anchorage", coords: { lat: 61.2181, lng: -149.9003 }, tz: "America/Anchorage", settings: PrayerTiming.DEFAULT_TIMING_SETTINGS, preMidnightProbe: new Date("2026-06-23T07:59:00Z"), postMidnightProbe: new Date("2026-06-23T08:01:00Z"), expectedDayDKey: "2026-06-22", expectNextDayFasting: true },
            { label: "Reykjavik", coords: { lat: 64.1466, lng: -21.9426 }, tz: "Atlantic/Reykjavik", settings: PrayerTiming.DEFAULT_TIMING_SETTINGS, preSunsetProbe: new Date("2026-06-23T00:02:00Z"), postMidnightProbe: new Date("2026-06-23T00:05:00Z"), expectedDayDKey: "2026-06-22", expectNextDayFasting: true },
            { label: "Vigo (+260m Maghrib)", coords: { lat: 42.2406, lng: -8.7207 }, tz: "Europe/Madrid", settings: { ...PrayerTiming.DEFAULT_TIMING_SETTINGS, adjustments: { ...PrayerTiming.DEFAULT_TIMING_SETTINGS.adjustments, maghrib: 260 } }, preMidnightProbe: new Date("2026-03-07T22:55:00Z"), postMidnightProbe: new Date("2026-03-07T23:06:00Z"), expectedDayDKey: "2026-03-07", expectNextDayFasting: true }
          ];
          for (const tc of postMidnightCases) {
            state.coords = tc.coords; state.cityTimeZone = tc.tz; state.location = { ...(prevLocation || {}), lat: tc.coords.lat, lng: tc.coords.lng, tz: tc.tz };
            state.calcSettings = tc.settings; state.hijri = null; state.hijriDayBuckets = prevBuckets; state.calendarSchedule = prevSchedule;
            coreHooks.invalidateWorshipCache();
            const prevMaghribMs = PrayerTiming.computePrayerTimes(tc.coords, PrayerTiming.shiftCalendarDate(tc.postMidnightProbe, -1, tc.tz), tc.settings, { timeZone: tc.tz }).pt.maghrib.getTime();
            const inGracePM = new Date(prevMaghribMs + 5 * 60000);
            const afterMag1 = new Date(prevMaghribMs + 1);
            const graceEnd1 = new Date(prevMaghribMs + IFTAR_GRACE_MS + 1);

            const stTw = buildWorshipStations(tc.postMidnightProbe);
            const iftarTw = stTw.find(s => s.id === "iftar");
            assert(Boolean(iftarTw) && iftarTw.time.getTime() === prevMaghribMs && !stTw.find(s => s.id === "imsak") && TzDate.getCivilDateKey(iftarTw.dayAnchor, tc.tz) === tc.expectedDayDKey, `Post-midnight ${tc.label}: Day D iftar must remain active with dayAnchor=${tc.expectedDayDKey}`);
            assert(worshipCache.nextTransitionMs <= prevMaghribMs + 1 && !isWorshipCacheValid(afterMag1) && getWorshipCacheKey(tc.postMidnightProbe) !== getWorshipCacheKey(afterMag1), `Post-midnight ${tc.label}: twilight must expire at maghrib+1ms`);

            const postAlerts = buildAlertStations(tc.postMidnightProbe, worshipCache.coreStations);
            const postIftarAlert = postAlerts.find(a => a.id === "iftar" && !a.isPreAlert);
            const postSwIftar = buildSwSchedulePayload(tc.postMidnightProbe, worshipCache.coreStations, postAlerts)?.stations?.find(s => s.id === "iftar" && !s.isPreAlert);
            assert(Boolean(postIftarAlert) && postIftarAlert.time.getTime() === prevMaghribMs && postSwIftar?.tag === `${tc.expectedDayDKey}-iftar`, `Post-midnight ${tc.label}: Day D iftar alert & SW tag must match ${tc.expectedDayDKey}-iftar`);
            if (tc.preMidnightProbe) {
              coreHooks.invalidateWorshipCache(); buildWorshipStations(tc.preMidnightProbe);
              const preAlerts = buildAlertStations(tc.preMidnightProbe, worshipCache.coreStations);
              const preSwIftar = buildSwSchedulePayload(tc.preMidnightProbe, worshipCache.coreStations, preAlerts)?.stations?.find(s => s.id === "iftar" && !s.isPreAlert);
              assert(preSwIftar?.tag === postSwIftar?.tag, `Post-midnight ${tc.label}: SW iftar tag must stay identical across civil midnight`);
            }

            coreHooks.invalidateWorshipCache();
            const iftarGr = buildWorshipStations(inGracePM).find(s => s.id === "iftar");
            assert(iftarGr?.time.getTime() === prevMaghribMs && worshipCache.nextTransitionMs <= prevMaghribMs + IFTAR_GRACE_MS + 1 && !isWorshipCacheValid(graceEnd1) && getWorshipCacheKey(inGracePM) !== getWorshipCacheKey(graceEnd1), `Post-midnight ${tc.label}: 20m Iftar grace must hold Day D iftar & expire at maghrib+20m+1ms`);
            const stAfterGr = buildWorshipStations(graceEnd1);
            const iftarAfterGr = stAfterGr.find(s => s.id === "iftar");
            if (tc.expectNextDayFasting) {
              assert(Boolean(iftarAfterGr) && iftarAfterGr.time.getTime() !== prevMaghribMs && stAfterGr.some(s => s.id === "imsak"), `Post-midnight ${tc.label}: after grace expiry, must advance to Day D+1 fasting`);
            } else {
              assert(!iftarAfterGr, `Post-midnight ${tc.label}: after grace expiry on non-fasting Day D+1, iftar must clear`);
            }
            if (tc.preSunsetProbe) {
              coreHooks.invalidateWorshipCache();
              const stPre = buildWorshipStations(tc.preSunsetProbe);
              assert(stPre.some(s => s.id === "iftar" && s.time.getTime() === prevMaghribMs) && worshipCache.dailyBase?.eveningMaghribDate === null, `Post-midnight ${tc.label}: isBeforePrevSunset must remain on Day D daytime schedule`);
            }
          }

          // Reykjavik post-midnight twilight Day D occasion deed lookup (ID 182 on 9 Dhu al-Hijjah, bucketed & fallback)
          state.coords = { lat: 64.1466, lng: -21.9426 }; state.cityTimeZone = "Atlantic/Reykjavik";
          state.location = { ...(prevLocation || {}), lat: 64.1466, lng: -21.9426, tz: "Atlantic/Reykjavik" };
          state.calcSettings = PrayerTiming.DEFAULT_TIMING_SETTINGS; state.hijri = { year: 1447, month: 12, day: 10 };
          const reykTw = new Date("2026-06-23T00:05:00Z");
          const reykAfterMag = new Date(PrayerTiming.computePrayerTimes(state.coords, PrayerTiming.shiftCalendarDate(reykTw, -1, state.cityTimeZone), state.calcSettings, { timeZone: state.cityTimeZone }).pt.maghrib.getTime() + 1);
          const origLookup = WorshipSchedule.lookupDayBucketIds;
          const capturedTwCalls = [];
          WorshipSchedule.lookupDayBucketIds = function (...args) { capturedTwCalls.push(args); return origLookup.apply(this, args); };
          try {
            state.hijriDayBuckets = prevBuckets; state.calendarSchedule = prevSchedule; coreHooks.invalidateWorshipCache();
            assert(buildWorshipStations(reykTw).some(s => s.rawItem && Number(s.rawItem.id) === 182), "Reykjavik bucketed twilight: ID 182 must be loaded");
            const prevDayCall = capturedTwCalls.find(a => a[1] === 12 && a[2] === 9);
            assert(Boolean(prevDayCall) && prevDayCall[5] === 6 && prevDayCall[6] === 22, "Reykjavik bucketed twilight: lookupDayBucketIds must receive Day D civil date 6-22");
            assert(!buildWorshipStations(reykAfterMag).some(s => s.rawItem && Number(s.rawItem.id) === 182), "Reykjavik bucketed twilight: ID 182 must expire after Maghrib+1ms");
          } finally {
            WorshipSchedule.lookupDayBucketIds = origLookup;
          }
          state.hijriDayBuckets = null; state.calendarSchedule = prevSchedule; coreHooks.invalidateWorshipCache();
          assert(buildWorshipStations(reykTw).some(s => s.rawItem && Number(s.rawItem.id) === 182), "Reykjavik fallback twilight: ID 182 must be loaded via dayRuleMatcherFn");
        } finally {
          state.coords = prevCoords; state.cityTimeZone = prevTz; state.location = prevLocation;
          state.alertPrefs = prevAlertPrefs; state.timerFilters = prevTimerFilters;
          state.hijriDayBuckets = prevBuckets; state.calendarSchedule = prevSchedule;
        }
      } finally {
        state.calcSettings = prevCalcSettings; state.hijri = prevHijri;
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


async function validateNormArMemoization(datasets) {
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
  assert(JSON.stringify(coldSnapshot) === JSON.stringify(warmSnapshot), "Cold startup with getItemSearchFields=() => null must produce identical stations, deeds, taqibat, and night-prayer results as precomputed search fields");

  // 3. Verify lazy search-helpers integration reuses getOrComputeItemNormField consistently
  const sampleCold = coldItems[0];
  const sf = computeItemSearchFields(sampleCold);
  assert(sf && sf._normTitle === getOrComputeItemNormField(sampleCold, "_normTitle", "title") && sf._normMain === getOrComputeItemNormField(sampleCold, "_normMain", "main"), "computeItemSearchFields must match getOrComputeItemNormField output for cold-cached items");

  // 4. Static regression checks for deferred mainNorm, _normType caching, and hoisted islamicDayName
  runSourceChecks(assert, [
    {
      file: "assets/js/worship-engine.js",
      mustInclude: [
        ["getOrComputeItemNormField", "worship-engine.js must fall back to shared getOrComputeItemNormField"],
        ['getItemNormField(raw, "_normType", "type")', "worship-engine.js isTaqibatDeed must cache type via _normType"],
        ['getItemNormField(it, "_normType", "type")', "worship-engine.js classifyWorshipItem must cache type via _normType"]
      ],
      mustMatch: [[/const islamicDayName = normArSafe\(DOW_NAMES\[islamicDow\]\);\s*for \(let i = 0; i < state\.data\.length/, "buildWorshipStations must hoist islamicDayName outside the state.data loop"]]
    },
    { file: "assets/js/search-helpers.js", mustInclude: [["getOrComputeItemNormField", "search-helpers.js must reuse getOrComputeItemNormField"]] }
  ]);
  const weJs = readText("assets/js/worship-engine.js");
  const resolveParentBody = weJs.slice(weJs.indexOf("function resolveParentStationId"), weJs.indexOf("function getValidTimeMs"));
  const classifyBody = weJs.slice(weJs.indexOf("function classifyWorshipItem"), weJs.indexOf("function analyzeTimedSpecToggleDeps"));
  assert(Boolean(resolveParentBody) && !resolveParentBody.includes("const mainNorm = getItemNormField"), "resolveParentStationId must defer mainNorm until anchorToMap === 'fajr'");
  assert(Boolean(classifyBody) && !classifyBody.includes("const mainNorm = getItemNormField"), "classifyWorshipItem must defer mainNorm until structuredAnchor and title match fail");

  // 5. Regression: refreshWorshipProgressUI shares getMemoizedFilteredSchedule so standalone timed deeds stay counted in renderDailySummary
  {
    const timesJs = readText("assets/js/pages/times.js");
    const tiJs = readText("assets/js/pages/times-interactions.js");
    const ctxStart = timesJs.indexOf("function getTimesInteractionsCtx()");
    const ctxEnd = timesJs.indexOf("function openStationModal(", ctxStart);
    const ctxBody = ctxStart >= 0 && ctxEnd > ctxStart ? timesJs.slice(ctxStart, ctxEnd) : "";
    assert(ctxBody.includes("getMemoizedFilteredSchedule"), "getTimesInteractionsCtx must expose getMemoizedFilteredSchedule");
    assert(!ctxBody.includes("getRawAnytimeDeeds"), "getTimesInteractionsCtx must remove unused getRawAnytimeDeeds");
    assert(ctxBody.includes("getCoreStations"), "getTimesInteractionsCtx must keep getCoreStations for hero clock and alert rescheduling");
    const refreshStart = tiJs.indexOf("export function refreshWorshipProgressUI(");
    const refreshEnd = tiJs.indexOf("const stationMap = new Map(", refreshStart);
    const refreshBody = refreshStart >= 0 && refreshEnd > refreshStart ? tiJs.slice(refreshStart, refreshEnd) : "";
    assert(refreshBody.includes("getMemoizedFilteredSchedule().filtered.coreStations"), "refreshWorshipProgressUI must read activeCoreStations from getMemoizedFilteredSchedule().filtered.coreStations");
    assert(refreshBody.includes("worshipCache.standaloneTimedDeeds"), "refreshWorshipProgressUI fallback must combine worshipCache.standaloneTimedDeeds");

    const { refreshWorshipProgressUI } = await import("../../assets/js/pages/times-interactions.js");
    const fridayDate = new Date("2026-12-25T09:00:00Z");
    const runFridayProgressParity = (filters) => {
      let summaryViaMemo = null;
      let summaryViaFallback = null;
      let expectedCombined = null;
      withWorshipEnv(
        {
          coords: BAGHDAD_COORDS,
          cityTimeZone: BAGHDAD_TZ,
          data: homeIndex,
          calendarSchedule: schedule,
          hijriDayBuckets: buckets,
          stateOverrides: {
            timerFilters: filters,
            hijri: { year: 1448, month: 7, day: 15 }
          },
          globals: {
            document: {
              querySelectorAll: () => [],
              querySelector: () => null,
              getElementById: () => null
            }
          }
        },
        () => {
          buildWorshipStations(fridayDate);
          const core = worshipCache.coreStations || [];
          const standalone = worshipCache.standaloneTimedDeeds || [];
          const combined = [...core, ...standalone];
          const normFilters = WorshipSchedule.normalizeTimerFilters(filters);
          expectedCombined = WorshipSchedule.filterWorshipSchedule(combined, worshipCache.groupedMafatih, worshipCache.anytimeDeeds, normFilters).coreStations;
          refreshWorshipProgressUI({
            worshipRenderState: { openDrawers: new Set() },
            getCoreStations: () => core,
            getMemoizedFilteredSchedule: () => ({ filtered: { coreStations: expectedCombined } }),
            renderDailySummary: list => { summaryViaMemo = list; },
            buildCardFootHtml: () => "",
            syncDrawerToggleSummary: () => {},
            getDrawerFilterState: () => ({ query: "", remainingOnly: false }),
            buildDrawerSig: () => ""
          });
          refreshWorshipProgressUI({
            worshipRenderState: { openDrawers: new Set() },
            getCoreStations: () => core,
            renderDailySummary: list => { summaryViaFallback = list; },
            buildCardFootHtml: () => "",
            syncDrawerToggleSummary: () => {},
            getDrawerFilterState: () => ({ query: "", remainingOnly: false }),
            buildDrawerSig: () => ""
          });
        }
      );
      return { expectedCombined, summaryViaMemo, summaryViaFallback };
    };

    const defRes = runFridayProgressParity(WorshipSchedule.DEFAULT_TIMER_FILTERS);
    const defIds = (defRes.summaryViaMemo || []).map(s => s.id);
    const defFbIds = (defRes.summaryViaFallback || []).map(s => s.id);
    assert(defIds.length === defRes.expectedCombined.length && defIds.join(",") === defRes.expectedCombined.map(s => s.id).join(","), `Friday default refreshWorshipProgressUI must pass all ${defRes.expectedCombined.length} combined timed stations to renderDailySummary (got ${defIds.length})`);
    assert(defFbIds.join(",") === defIds.join(","), "Friday default refreshWorshipProgressUI fallback must match memoized combined timed stations");
    assert(defIds.includes("m-449") && defIds.includes("m-460") && defIds.includes("m-304"), `Friday default refreshWorshipProgressUI must retain standalone timed deeds m-449..m-460 and m-304 (got ${JSON.stringify(defIds)})`);

    const nawafilRes = runFridayProgressParity({ ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nawafil: true });
    const nawafilIds = (nawafilRes.summaryViaMemo || []).map(s => s.id);
    assert(nawafilIds.includes("m-503") && nawafilIds.length === nawafilRes.expectedCombined.length, `Friday nawafil=true refreshWorshipProgressUI must retain standalone timed deed m-503 (got ${JSON.stringify(nawafilIds)})`);
  }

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
    await validateNormArMemoization(ds)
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
