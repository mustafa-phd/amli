// Consolidated timing-windows, devotional-timing-accuracy, astro-engine & schedule-occasions validator
import {
  runCli, loadCoreDatasets, readJson, readText, createAssert, withPatched, runSourceChecks, stripArabicDiacritics, DETAIL_CHUNK_STEP,
  VALID_RULE_TYPES, collectBucketIds, createEmptyBuckets, indexRulesIntoBuckets, validatorResult,
  createMockDocument, withMockEnv, withWorshipEnv, withFullCatalogWorshipEnv, createMockServiceWorker,
  createMockStorage, runInVmSandbox, BAGHDAD_COORDS, BAGHDAD_TZ, installMockNotification, ARABIC_LETTER_RE, CITY_PRESETS, applyCityState
} from "./lib/harness.mjs";
import { deriveAnnualLabelAr, extractEmbeddedAnnualTimingSpans } from "./build-catalog.mjs";
import AstroEngine from "../../assets/js/astro-engine.js";
import WorshipSchedule, { buildWorshipStations, worshipCache, getWorshipCacheKey, isWorshipCacheValid, isActiveScheduleCompletionDayKey, resolveExecutionWindow, classifyWorshipItem } from "../../assets/js/worship-engine.js";
import TzDate, { lookupDayBucketIds, resolvePrayerTriggerStartOffset, matchesWindowHijriDay, isNocturnalWindowAnchor, visitExecutionWindowFireTimesMs, resolveHijriOccasionFireTimesMs } from "../../assets/js/tz-calc.js";
import { state, coreHooks, lazyHooks, ALERT_CATCHUP_MS, HIJRI_CONFIG, ALERT_PREFS_KEY, HIJRI_OFFSET_KEY, CANONICAL_SHELF_ORDER, normalizeTimerFilters, normAr, getOrComputeItemNormField } from "../../assets/js/state.js";
import { resolveTimedDeedPhaseMatch, resolveTimedDeedFireTimesForItem, resolveTimedDeedInstancesForDay, visitTimedDeedTriggersForDay, resolveHijriOccasionsForDay } from "../../assets/js/alert-rules.js";
import {
  bootPage, invalidateWorshipCache, syncProgressViews, syncHijriRollover, scheduleNextSunsetRollover, ensureSunsetEngineForHijri,
  openItemReader, openItemReader as coreOpenItemReader, setHijriOffset, triggerBackgroundAlertSync, dismissToast, getHijriDateKey, getIslamicDayKey,
  resolveCivilHijriDate, getCivilWorshipDayKey, getItemProgress, computeAutoHijriDate, monthLen,
  hijriToGregorian, fmtTime, fmtTimeWithSeconds, DEFAULT_CALC_SETTINGS, addHijriDays
} from "../../assets/js/core-app.js";
import { handleCrossTabStorageEvent } from "../../assets/js/cross-tab-sync.js";
import { computeMonthlyTimetable, clearMonthlyTimetableCache } from "../../assets/js/imsakiyah-modal.js";
import { countFastedDays, getWorshipDayFastingStatus, setWorshipDayFastingStatus } from "../../assets/js/worship-history.js";
import { renderTrackerChecklist } from "../../assets/js/pages/tracker.js";
import { getCanonicalShelf, precomputeSearchFields, getItemSearchFields, computeItemSearchFields } from "../../assets/js/search-helpers.js";
import { CORE_STATION_GUIDES, TIMER_FILTER_DEFS, openStationModal } from "../../assets/js/pages/times-interactions.js";
import { MAJOR_HIJRI_OCCASION_MAP, buildHijriOccasionFocusUrl, buildAlertStations, buildSwSchedulePayload } from "../../assets/js/alert-sync.js";
import { TASBIH_PRESETS, TASBIH_PRESET_ORDER, TASBIH_PRESET_GROUPS, TASBIH_GROUP_DEFS, DEED_TASBIH_PRESETS, TASBIH_PRESET_GUIDE, getTasbihPresetGuide } from "../../assets/js/tasbih-state.js";
import { getContextualTasbihPresetIds } from "../../assets/js/tasbih-modal.js";
import { filterHomeDeedsWithQuery, syncShelfDeedButtonsCompletion } from "../../assets/js/shell-dom.js";
const PrayerTiming = AstroEngine;
const SunsetBoundary = AstroEngine;

const withCatalogEnv = (datasets, opts, fn) => withFullCatalogWorshipEnv({
  datasets,
  calcSettings: { ...DEFAULT_CALC_SETTINGS },
  ...(opts || {})
}, fn);

function resolveDatasets(datasets, keys = ["full", "buckets", "schedule"]) {
  const wanted = new Set(keys);
  const out = {};
  let calJson = null;
  const getCal = () => (calJson ??= readJson("data/calendar_schedule.json"));
  if (wanted.has("full")) out.full = datasets?.full ?? readJson("data/mafatih_full.json");
  if (wanted.has("buckets")) out.buckets = datasets?.buckets ?? getCal().buckets;
  if (wanted.has("schedule")) out.schedule = datasets?.schedule ?? getCal().rules;
  if (wanted.has("homeIndex")) out.homeIndex = datasets?.homeIndex ?? readJson("data/mafatih_home_index.json");
  return out;
}

const ASTRO_CITIES = Object.freeze({
  oslo: { name: "Oslo", lat: 59.9139, lng: 10.7522, tz: "Europe/Oslo" },
  reykjavik: { name: "Reykjavik", lat: 64.1466, lng: -21.9426, tz: "Atlantic/Reykjavik" },
  tromso: { name: "Tromso", lat: 69.6492, lng: 18.9553, tz: "Europe/Oslo" },
  ushuaia: { name: "Ushuaia", lat: -54.8019, lng: -68.303, tz: "America/Argentina/Ushuaia" },
  london: { name: "London", lat: 51.5074, lng: -0.1278, tz: "Europe/London" },
  stockholm: { name: "Stockholm", lat: 59.3293, lng: 18.0686, tz: "Europe/Stockholm" },
  helsinki: { name: "Helsinki", lat: 60.1699, lng: 24.9384, tz: "Europe/Helsinki" },
  oulu: { name: "Oulu", lat: 65.0121, lng: 25.4651, tz: "Europe/Helsinki" },
  copenhagen: { name: "Copenhagen", lat: 55.6761, lng: 12.5683, tz: "Europe/Copenhagen" },
  paris: { name: "Paris", lat: 48.8566, lng: 2.3522, tz: "Europe/Paris" },
  berlin: { name: "Berlin", lat: 52.52, lng: 13.405, tz: "Europe/Berlin" },
  mecca: { name: "Mecca", lat: 21.4225241, lng: 39.8261818, tz: "Asia/Riyadh" },
  najaf: { name: "Najaf", lat: 32.0, lng: 44.336, tz: BAGHDAD_TZ },
  baghdad: { name: "Baghdad", ...BAGHDAD_COORDS, tz: BAGHDAD_TZ },
  svalbard: { name: "Svalbard", lat: 78.2232, lng: 15.6267, tz: "Arctic/Longyearbyen" }
});

const daySchedule = (city, civil, settings = {}) =>
  AstroEngine.computeDaySchedule({ lat: city.lat, lng: city.lng }, civil, { method: "Jafari", ...settings }, { timeZone: city.tz });

const solveAltitudeMs = (civil, city, angle, isMorning) => {
  const h = AstroEngine.solveAltitudeUtcHours(civil.year, civil.month, civil.day, city.lat, city.lng, angle, isMorning);
  return Number.isFinite(h) ? Math.trunc(Date.UTC(civil.year, civil.month - 1, civil.day) + h * 3600000) : NaN;
};

// === PART 1: Timing Windows Schema & Semantic Guards ===
const VALID_RECURRENCES = new Set(["anytime", "daily", "weekly", "annual", "monthly"]);
const VALID_PHASES = new Set(["day", "night", "both"]);
const VALID_ANCHORS = new Set([
  "fajr",
  "sunrise",
  "dhuhr",
  "asr",
  "sunset",
  "maghrib",
  "isha",
  "midnight",
  "next_fajr",
  "last_third",
  "day_hour"
]);
const VALID_PRAYER_TRIGGERS = new Set(["fajr", "dhuhr", "asr", "maghrib", "isha"]);
const ALL_OBLIGATORY_PRAYERS = ["fajr", "dhuhr", "asr", "maghrib", "isha"];
const VALID_TRIGGER_POSITIONS = new Set(["before", "during", "after"]);
const EMBEDDED_UI_BADGE_LEAK_RE = /\((?:سنوي|يومي|أسبوعي|شهري|غير مقيد)\s*•[^)]+\)/;
const IN_PRAYER_SUJOOD_RE = /في\s+سجدة\s+(?:الفريضة|الصلوات\s+المفروضة)/;
const NIGHT_WORDING_RE = /(?:وليالي|وليلة|ليالي|ليلة|أسحار|سحر)/;
const DAY_WORDING_RE = /(?:أيام|يوم|نهار)/;

// Semantic timing guard patterns & canonical IDs (scoped to entry_kind === "practice")
const POST_OBLIGATORY_PRAYER_RE = /(?:بعد|عقب)\s+(?:كل\s+)?(?:صلاة\s+(?:مفروضة|واجبة)|الصلوات\s+الفرائض|(?:ال)?فريضة(?!\s+(?:الصبح|الفجر|الظهر|العصر|المغرب|العشاء))|الفرائض)/;
const CANONICAL_POST_PRAYER_IDS = new Set([104, 134]);
const SUNRISE_WORDING_RE = /(?:طلوع\s+الشمس|الشروق|الطلوعين)/;
const SUNSET_WORDING_RE = /(?:غروب\s*ها|غروب\s+الشمس|الغروب)/;
const MAGHRIB_TO_ISHA_WORDING_RE = /بين\s+(?:صلاتي\s+)?المغرب\s+والعشاء/;
const FIVE_PRAYER_DAILY_WORDING_RE = /(?:في\s+دبر\s+كل\s+صلاة|عقب\s+كل\s+صلاة|بعد\s+كل\s+صلاة|الصلوات\s+الخمس|الصلوات\s+المفروضة|الفرائض\s+الخمس|توزيعها\s+76\s+مرة)/;
const FAJR_AND_MAGHRIB_DAILY_WORDING_RE = /(?:بعد\s+صلاة\s+(?:الفجر|الصبح)\s+و(?:بعد\s+صلاة\s+|صلاة\s+)?المغرب|بعد\s+(?:الفجر|الصبح)\s+والمغرب)/;
const WEEKDAY_EVE_PRESCRIPTION_RE = /ليلة\s+(?:السبت|الأحد|الاحد|الاثنين|الإثنين|الثلاثاء|الأربعاء|الاربعاء|الخميس|الجمعة)/;
const ANNUAL_PRAYER_WINDOW_TITLE_RE = /(?:بعد\s+صلاة\s+المغرب|بين\s+(?:صلاتي\s+)?المغرب\s+والعشاء|عند\s+الزوال|زوال\s+الشمس|(?<!إلى\s+)عصر\s+يوم|بعد\s+صلاة\s+(?:الظهر|العصر|الفجر|الصبح|العشاء))/;
const AFTER_MAGHRIB_TITLE_RE = /بعد\s+صلاة\s+المغرب/;
const CANONICAL_ANNUAL_PRAYER_ANCHORED_IDS = new Set([106, 113, 120, 190]);

// Strict temporal <-> execution_window.recurrence mapping
const TEMPORAL_TO_RECURRENCE = new Map([
  ["بدون تاريخ أو وقت محدد", "anytime"],
  ["يومي / أوقات اليوم", "daily"],
  ["أسبوعي / أيام الأسبوع", "weekly"],
  ["سنوي / أشهر محددة", "annual"],
  ["شهري (كل شهر)", "monthly"]
]);

// Internal deduplication notes forbidden in user-facing execution_window.label_ar
const INTERNAL_DEDUP_LABEL_RE = /(?:نسخة\s+مكررة|يُ?جدول\s+عبر)/;

function isGenericDailyFullDaySpan(startAnchor, endAnchor) {
  return (
    (startAnchor === "fajr" && endAnchor === "sunset") ||
    (startAnchor === "sunrise" && endAnchor === "sunset")
  );
}

function isMultiDayAnnualOrMonthly(w) {
  if (w.recurrence === "monthly") return true;
  if (w.recurrence !== "annual") return false;
  if (w.all_month === true) return true;
  if (w.solar_range && typeof w.solar_range === "object") {
    return w.solar_range.start_month !== w.solar_range.end_month || w.solar_range.start_day !== w.solar_range.end_day;
  }
  if (w.hijri_day_range && Number.isInteger(w.hijri_day_range.start) && Number.isInteger(w.hijri_day_range.end)) {
    return w.hijri_day_range.end > w.hijri_day_range.start;
  }
  if (Array.isArray(w.hijri_days) && w.hijri_days.length > 1) return true;
  if (Array.isArray(w.dates) && w.dates.length > 1) return true;
  return false;
}

function validateSolarRange(idStr, label, sr, { assert, check }) {
  if (!check(sr && typeof sr === "object" && !Array.isArray(sr), `ID ${idStr}: ${label} must be an object`)) return;
  const { start_month, start_day, end_month, end_day } = sr;
  assert(Number.isInteger(start_month) && start_month >= 1 && start_month <= 12, `ID ${idStr}: ${label}.start_month must be an integer 1..12 (got ${JSON.stringify(start_month)})`);
  assert(Number.isInteger(start_day) && start_day >= 1 && start_day <= 31, `ID ${idStr}: ${label}.start_day must be an integer 1..31 (got ${JSON.stringify(start_day)})`);
  assert(Number.isInteger(end_month) && end_month >= 1 && end_month <= 12, `ID ${idStr}: ${label}.end_month must be an integer 1..12 (got ${JSON.stringify(end_month)})`);
  assert(Number.isInteger(end_day) && end_day >= 1 && end_day <= 31, `ID ${idStr}: ${label}.end_day must be an integer 1..31 (got ${JSON.stringify(end_day)})`);
}

function isGenericSpan(startAnchor, endAnchor) {
  return (
    (startAnchor === "sunrise" && endAnchor === "sunset") ||
    (startAnchor === "sunset" && endAnchor === "next_fajr")
  );
}

function validateSubWindow(idStr, idx, sw, { assert, check }) {
  if (!check(sw && typeof sw === "object" && !Array.isArray(sw), `ID ${idStr} windows[${idx}]: must be an object`)) return;
  assert(sw.phase === undefined || VALID_PHASES.has(sw.phase), `ID ${idStr} windows[${idx}]: invalid phase ${JSON.stringify(sw.phase)}`);
  assert(VALID_ANCHORS.has(sw.start_anchor), `ID ${idStr} windows[${idx}]: invalid start_anchor ${JSON.stringify(sw.start_anchor)}`);
  assert(VALID_ANCHORS.has(sw.end_anchor), `ID ${idStr} windows[${idx}]: invalid end_anchor ${JSON.stringify(sw.end_anchor)}`);
  assert(sw.start_offset_mins === undefined || Number.isFinite(sw.start_offset_mins), `ID ${idStr} windows[${idx}]: non-finite start_offset_mins`);
  assert(sw.end_offset_mins === undefined || Number.isFinite(sw.end_offset_mins), `ID ${idStr} windows[${idx}]: non-finite end_offset_mins`);
  if (sw.weekdays !== undefined && check(Array.isArray(sw.weekdays) && sw.weekdays.length > 0, `ID ${idStr} windows[${idx}]: weekdays must be a non-empty array when present`)) {
    for (const d of sw.weekdays) {
      assert(Number.isInteger(d) && d >= 0 && d <= 6, `ID ${idStr} windows[${idx}]: invalid weekday ${JSON.stringify(d)}`);
    }
  }
}

function validateTimingWindows(datasets) {
  const { errors, assert, check } = createAssert();
  const { full, schedule } = datasets ?? loadCoreDatasets();
  const timing = Object.fromEntries(full.map(item => [String(item.id), item.execution_window]));

  const fullById = new Map(full.map(item => [String(item.id), item]));

  for (const item of full) {
    const idStr = String(item.id);
    const w = timing[idStr];
    if (!check(w && typeof w === "object" && !Array.isArray(w), `ID ${idStr}: missing or invalid entry in data/timing_windows.json`)) continue;

    assert(VALID_RECURRENCES.has(w.recurrence), `ID ${idStr}: invalid recurrence ${JSON.stringify(w.recurrence)}`);
    if (check(typeof w.label_ar === "string" && ARABIC_LETTER_RE.test(w.label_ar.trim()), `ID ${idStr}: label_ar must be a non-empty Arabic string`)) {
      assert(!INTERNAL_DEDUP_LABEL_RE.test(w.label_ar), `ID ${idStr}: label_ar must not contain internal deduplication notes (${JSON.stringify(w.label_ar)})`);
    }

    // Strict temporal vs execution_window.recurrence parity
    const expectedRecurrence = TEMPORAL_TO_RECURRENCE.get(item.temporal);
    if (check(expectedRecurrence, `ID ${idStr}: unrecognized temporal category ${JSON.stringify(item.temporal)}`)) {
      assert(w.recurrence === expectedRecurrence, `ID ${idStr}: temporal ${JSON.stringify(item.temporal)} expects recurrence='${expectedRecurrence}', got ${JSON.stringify(w.recurrence)}`);
    }

    // Canonical duplicate pointer invariants
    if (item.canonical_id !== undefined) {
      const target = fullById.get(String(item.canonical_id));
      if (check(target && item.canonical_id !== item.id, `ID ${idStr}: canonical_id=${JSON.stringify(item.canonical_id)} must reference another existing entry`)) {
        assert(item.schedule_mode === "excluded", `ID ${idStr}: duplicate entry with canonical_id=${item.canonical_id} must have schedule_mode='excluded'`);
        assert(item.calendar_rules === undefined, `ID ${idStr}: duplicate entry with canonical_id=${item.canonical_id} must not have calendar_rules`);
        assert(item.requires_wudu === target.requires_wudu, `ID ${idStr}: duplicate entry requires_wudu (${item.requires_wudu}) diverges from canonical ID ${item.canonical_id} (${target.requires_wudu})`);
      }
    } else {
      assert(item.schedule_mode !== "excluded", `ID ${idStr}: schedule_mode='excluded' requires a valid canonical_id (non-duplicate entries must not be excluded)`);
    }

    assert(!(w.phase !== undefined && !VALID_PHASES.has(w.phase)), `ID ${idStr}: invalid phase ${JSON.stringify(w.phase)}`);
    assert(!(w.is_eve !== undefined && typeof w.is_eve !== "boolean"), `ID ${idStr}: is_eve must be boolean`);
    assert(!(w.include_eve !== undefined && typeof w.include_eve !== "boolean"), `ID ${idStr}: include_eve must be boolean`);
    assert(!(w.is_eve === true && w.include_eve === true), `ID ${idStr}: cannot set both is_eve=true and include_eve=true`);

    if (w.recurrence !== "anytime") {
      assert(VALID_ANCHORS.has(w.start_anchor), `ID ${idStr}: invalid start_anchor ${JSON.stringify(w.start_anchor)} for recurrence '${w.recurrence}'`);
      assert(VALID_ANCHORS.has(w.end_anchor), `ID ${idStr}: invalid end_anchor ${JSON.stringify(w.end_anchor)} for recurrence '${w.recurrence}'`);
      assert(!(w.start_offset_mins !== undefined && !Number.isFinite(w.start_offset_mins)), `ID ${idStr}: start_offset_mins must be a finite number`);
      assert(!(w.end_offset_mins !== undefined && !Number.isFinite(w.end_offset_mins)), `ID ${idStr}: end_offset_mins must be a finite number`);
    }

    if (w.recurrence === "weekly") {
      if (!Array.isArray(w.weekdays) || w.weekdays.length === 0) {
        errors.push(`ID ${idStr}: weekly recurrence requires non-empty weekdays[]`);
      } else {
        for (const d of w.weekdays) {
          assert(!(!Number.isInteger(d) || d < 0 || d > 6), `ID ${idStr}: invalid weekday ${JSON.stringify(d)}`);
        }
      }
    }

    if (w.prayer_triggers !== undefined) {
      if (!Array.isArray(w.prayer_triggers) || w.prayer_triggers.length === 0) {
        errors.push(`ID ${idStr}: prayer_triggers must be a non-empty array when present`);
      } else {
        for (const t of w.prayer_triggers) {
          assert(VALID_PRAYER_TRIGGERS.has(t), `ID ${idStr}: invalid prayer_trigger ${JSON.stringify(t)}`);
        }
      }
    }
    assert(!(w.trigger_position !== undefined && !VALID_TRIGGER_POSITIONS.has(w.trigger_position)), `ID ${idStr}: invalid trigger_position ${JSON.stringify(w.trigger_position)}`);
    assert(!(w.trigger_position === "during" && Number.isInteger(w.start_offset_mins) && w.start_offset_mins > 0), `ID ${idStr}: trigger_position='during' must not have positive start_offset_mins (got ${w.start_offset_mins})`);

    if (w.solar_range !== undefined) {
      validateSolarRange(idStr, "solar_range", w.solar_range, { assert, check });
    }
    if (Array.isArray(w.dates)) {
      for (let i = 0; i < w.dates.length; i++) {
        if (w.dates[i] && w.dates[i].solar_range !== undefined) {
          validateSolarRange(idStr, `dates[${i}].solar_range`, w.dates[i].solar_range, { assert, check });
        }
      }
    }

    if (w.windows !== undefined && check(Array.isArray(w.windows) && w.windows.length > 0, `ID ${idStr}: windows must be a non-empty array when present`)) {
      for (let i = 0; i < w.windows.length; i++) {
        validateSubWindow(idStr, i, w.windows[i], { assert, check });
      }
    }

    if (w.eve_dates !== undefined) {
      if (!Array.isArray(w.eve_dates) || w.eve_dates.length === 0) {
        errors.push(`ID ${idStr}: eve_dates must be a non-empty array when present`);
      } else {
        for (let i = 0; i < w.eve_dates.length; i++) {
          const spec = w.eve_dates[i];
          const validMonth = spec && Number.isInteger(spec.hijri_month) && spec.hijri_month >= 1 && spec.hijri_month <= 12;
          const dr = spec && spec.hijri_day_range;
          const validRange = Boolean(
            dr &&
            Number.isInteger(dr.start) &&
            Number.isInteger(dr.end) &&
            dr.start >= 1 &&
            dr.end <= 30 &&
            dr.start <= dr.end
          );
          const validDay = spec && (spec.hijri_last_day === true || validRange || (Number.isInteger(spec.hijri_day) && spec.hijri_day >= 1 && spec.hijri_day <= 30));
          assert(!(!validMonth || !validDay), `ID ${idStr}: eve_dates[${i}] must specify valid hijri_month (1..12) and hijri_day (1..30), hijri_day_range, or hijri_last_day=true (got ${JSON.stringify(spec)})`);
        }
      }
      assert(w.phase === "both", `ID ${idStr}: eve_dates requires phase='both' (got ${JSON.stringify(w.phase)})`);
    }

    // Cross-check is_eve / include_eve flags and schedule parity against calendar_schedule.json
    const schedRules = schedule?.[idStr];
    if (
      item.entry_kind === "practice" &&
      item.schedule_mode !== "excluded" &&
      (w.recurrence === "annual" || w.recurrence === "monthly" || w.recurrence === "weekly")
    ) {
      assert(!(!Array.isArray(schedRules) || schedRules.length === 0), `ID ${idStr}: non-excluded ${w.recurrence} practice in timing_windows.json lacks a matching entry in data/calendar_schedule.json`);
    }
    if (Array.isArray(schedRules) && schedRules.length > 0) {
      const schedIsEve = schedRules.some(r => r.is_eve === true);
      const schedHasDayOnly = schedRules.some(r => r.is_eve !== true && r.include_eve !== true);
      const schedIncEve = schedRules.some(r => r.include_eve === true);
      const isMixedPhaseSchedule =
        w.phase === "both" &&
        w.is_eve !== true &&
        w.include_eve !== true &&
        schedIsEve &&
        schedHasDayOnly &&
        !schedIncEve;

      if (isMixedPhaseSchedule) {
        assert(!(!Array.isArray(w.eve_dates) || w.eve_dates.length === 0), `ID ${idStr}: mixed-phase schedule (phase='both' with daytime and is_eve=true rules) requires non-empty eve_dates[]`);
      } else {
        assert(Boolean(w.is_eve) === schedIsEve, `ID ${idStr}: timing_windows.is_eve (${Boolean(w.is_eve)}) diverges from calendar_schedule.json (${schedIsEve})`);
        assert(Boolean(w.include_eve) === schedIncEve, `ID ${idStr}: timing_windows.include_eve (${Boolean(w.include_eve)}) diverges from calendar_schedule.json (${schedIncEve})`);
        assert(!(Array.isArray(w.eve_dates) && w.eve_dates.length > 0), `ID ${idStr}: timing_windows.eve_dates requires mixed-phase calendar_schedule.json rules (both daytime and is_eve=true rules)`);
      }
      const hasWeekdayRule = schedRules.some(r => r && r.type === "weekday");
      if (hasWeekdayRule) {
        const hasWeekdayTimingMeta =
          w.recurrence === "weekly" ||
          (Array.isArray(w.weekdays) && w.weekdays.length > 0) ||
          (Array.isArray(w.windows) && w.windows.some(sw => sw && Array.isArray(sw.weekdays) && sw.weekdays.length > 0));
        assert(hasWeekdayTimingMeta, `ID ${idStr}: calendar_schedule.json contains a weekday rule but timing_windows.json lacks matching weekday timing metadata`);
      }
    }

    // Anchor-phase consistency
    assert(!(w.is_eve === true && w.start_anchor === "sunrise" && w.end_anchor === "sunset"), `ID ${idStr}: is_eve=true contradicts daytime sunrise->sunset anchors`);
    assert(!(w.is_eve === true && w.start_anchor === "sunset" && w.end_anchor === "next_fajr" && item.schedule_anchor === "isha"), `ID ${idStr}: nocturnal sunset->next_fajr item has stale schedule_anchor='isha' (expected 'layl')`);
    // Schedule override consistency guards
    if (item.schedule_mode === "anytime" && w.recurrence === "daily") {
      const hasPrayerTriggers = Array.isArray(w.prayer_triggers) && w.prayer_triggers.length > 0;
      const hasSubWindows = Array.isArray(w.windows) && w.windows.length > 0;
      const isNocturnalAnytimeSpan =
        (item.home_section === "bedtime" && w.start_anchor === "isha" && w.end_anchor === "next_fajr") ||
        (w.start_anchor === "midnight" && w.end_anchor === "next_fajr");
      const isPurposeSpecificAnchoredSpan =
        item.home_section === "purpose_specific" &&
        w.start_anchor === "fajr" &&
        (w.end_anchor === "sunrise" || w.end_anchor === "isha");
      const hasSpecificSubDayWindow =
        !isGenericDailyFullDaySpan(w.start_anchor, w.end_anchor) &&
        !isNocturnalAnytimeSpan &&
        !isPurposeSpecificAnchoredSpan;
      assert(!(hasPrayerTriggers || hasSubWindows || hasSpecificSubDayWindow),  `ID ${idStr}: schedule_mode='anytime' conflicts with timed daily execution_window (${w.start_anchor}->${w.end_anchor})` );
    }
    if (item.home_section === "bedtime") {
      assert(item.schedule_mode === "anytime" && (item.schedule_anchor === null || item.schedule_anchor === undefined), `ID ${idStr}: bedtime/sleep deed (home_section='bedtime') must remain schedule_mode='anytime' with schedule_anchor=null (got mode=${JSON.stringify(item.schedule_mode)}, anchor=${JSON.stringify(item.schedule_anchor)})`);
    }
    if (w.recurrence === "daily" && item.schedule_mode === "timed") {
      const dualText = `${item.title || ""} ${w.label_ar || ""}`;
      if (/صباح/.test(dualText) && /(?:مساء|الليل)/.test(dualText)) {
        const hasDualWin = Array.isArray(w.windows) && w.windows.length >= 2;
        const hasDualTriggers = Array.isArray(w.prayer_triggers) && w.prayer_triggers.length >= 2;
        assert(hasDualWin || hasDualTriggers, `ID ${idStr}: daily timed deed mentioning both morning and evening/night must declare dual windows[] or prayer_triggers[]`);
      }
    }
    if (item.schedule_mode === "excluded" && w.recurrence !== "anytime") {
      const canonicalTiming = item.canonical_id !== undefined ? timing[String(item.canonical_id)] : null;
      const matchesCanonicalTiming = Boolean(canonicalTiming) && (
        JSON.stringify(w) === JSON.stringify(canonicalTiming) ||
        (
          w.recurrence === canonicalTiming.recurrence &&
          Array.isArray(canonicalTiming.windows) &&
          canonicalTiming.windows.some(
            cw =>
              cw.start_anchor === w.start_anchor &&
              cw.end_anchor === w.end_anchor &&
              (cw.start_offset_mins ?? 0) === (w.start_offset_mins ?? 0) &&
              (cw.end_offset_mins ?? 0) === (w.end_offset_mins ?? 0)
          )
        )
      );
      assert(matchesCanonicalTiming,  `ID ${idStr}: schedule_mode='excluded' with non-'anytime' execution_window must match canonical ID ${JSON.stringify(item.canonical_id)} timing_windows entry (got ${JSON.stringify(w.recurrence)})` );
    }
    assert(!(item.schedule_anchor === "layl" && w.end_anchor === "midnight"),  `ID ${idStr}: schedule_anchor='layl' conflicts with window ending at 'midnight' (bedtime entries should anchor at 'isha')` );
    if (w.include_eve === true) {
      assert(w.phase === "both", `ID ${idStr}: include_eve=true requires phase='both' (got ${JSON.stringify(w.phase)})`);
      assert(!(!Array.isArray(w.windows) || w.windows.length < 2), `ID ${idStr}: include_eve=true requires dual phase-tagged windows[] ('night' and 'day')`);
    }
    if (w.phase === "both") {
      if (!Array.isArray(w.windows) || w.windows.length < 2) {
        errors.push(`ID ${idStr}: phase='both' requires dual phase-tagged windows[] ('night' and 'day')`);
      } else {
        const hasNight = w.windows.some(sw => sw && sw.phase === "night");
        const hasDay = w.windows.some(sw => sw && sw.phase === "day");
        assert(!(!hasNight || !hasDay), `ID ${idStr}: phase='both' windows[] must include both 'night' and 'day' entries`);
      }
    }

    // Annual label_ar phase contradiction & canonical derivation parity checks
    if (w.recurrence === "annual" && typeof w.label_ar === "string") {
      const isEve = w.is_eve === true;
      const incEve = w.include_eve === true;
      const hasMixedEveDates = w.phase === "both" && Array.isArray(w.eve_dates) && w.eve_dates.length > 0;
      assert(!(!isEve && !incEve && !hasMixedEveDates && NIGHT_WORDING_RE.test(w.label_ar)), `ID ${idStr}: daytime-only annual label_ar contains nocturnal wording: ${JSON.stringify(w.label_ar)}`);
      assert(!(hasMixedEveDates && (!NIGHT_WORDING_RE.test(w.label_ar) || !DAY_WORDING_RE.test(w.label_ar))), `ID ${idStr}: mixed-phase annual label_ar must mention both daytime and eve wording: ${JSON.stringify(w.label_ar)}`);
      assert(!(isEve && DAY_WORDING_RE.test(w.label_ar)), `ID ${idStr}: eve-only annual label_ar contains daytime wording: ${JSON.stringify(w.label_ar)}`);
      assert(!(isEve && w.start_anchor === "last_third" && w.end_anchor === "next_fajr" && !/(?:أسحار|سحر)/.test(w.label_ar)), `ID ${idStr}: sahar (last_third->next_fajr) label_ar must indicate sahar: ${JSON.stringify(w.label_ar)}`);
      try {
        const expectedLabel = deriveAnnualLabelAr(w, w.label_ar);
        assert(w.label_ar === expectedLabel, `ID ${idStr}: annual label_ar diverges from canonical derivation: expected ${JSON.stringify(expectedLabel)}, got ${JSON.stringify(w.label_ar)}`);
      } catch (err) {
        errors.push(`ID ${idStr}: failed to derive annual label_ar: ${err.message}`);
      }
    }

    // Reject raw UI execution_window.label_ar badge leaks embedded inside guide.performance prose
    if (item.guide && typeof item.guide.performance === "string") {
      const perf = item.guide.performance;
      const embeddedSpans = extractEmbeddedAnnualTimingSpans(perf);
      assert(embeddedSpans.length <= 0, `ID ${idStr}: guide.performance must not embed raw annual timing badge (${JSON.stringify(embeddedSpans[0]?.label)})`);
      assert(!(typeof w.label_ar === "string" && w.label_ar && perf.includes(`(${w.label_ar})`)), `ID ${idStr}: guide.performance must not embed raw execution_window.label_ar (${JSON.stringify(w.label_ar)})`);
      const badgeLeakMatch = perf.match(EMBEDDED_UI_BADGE_LEAK_RE);
      assert(!badgeLeakMatch, `ID ${idStr}: guide.performance contains raw timing badge leak ${JSON.stringify(badgeLeakMatch?.[0])}`);
    }

    // Scoped semantic timing invariants for publishable practices
    if (item.entry_kind === "practice") {
      const title = typeof item.title === "string" ? item.title : "";
      const labelAr = typeof w.label_ar === "string" ? w.label_ar : "";
      const combinedTimingText = `${title} ${labelAr}`;

      // 1. Post-obligatory-prayer invariant
      const isPostObligatoryPrayer =
        POST_OBLIGATORY_PRAYER_RE.test(title) ||
        POST_OBLIGATORY_PRAYER_RE.test(labelAr) ||
        CANONICAL_POST_PRAYER_IDS.has(item.id);
      if (isPostObligatoryPrayer) {
        assert(w.recurrence !== "anytime", `ID ${idStr}: post-obligatory-prayer practice cannot use recurrence='anytime'`);
        const triggers = Array.isArray(w.prayer_triggers) ? w.prayer_triggers : [];
        const missingTriggers = ALL_OBLIGATORY_PRAYERS.filter(p => !triggers.includes(p));
        assert(!(missingTriggers.length > 0),  `ID ${idStr}: post-obligatory-prayer practice must declare all five prayer_triggers (missing: ${missingTriggers.join(", ")})` );
        assert(w.trigger_position === "after",  `ID ${idStr}: post-obligatory-prayer practice requires trigger_position='after' (got ${JSON.stringify(w.trigger_position)})` );
        if (isMultiDayAnnualOrMonthly(w)) {
          assert(w.include_eve === true, `ID ${idStr}: monthly/multi-day post-obligatory-prayer practice requires include_eve=true`);
          assert(w.phase === "both", `ID ${idStr}: monthly/multi-day post-obligatory-prayer practice requires phase='both' (got ${JSON.stringify(w.phase)})`);
          const hasNightWindow = Array.isArray(w.windows) && w.windows.some(sw => sw && sw.phase === "night");
          const hasDayWindow = Array.isArray(w.windows) && w.windows.some(sw => sw && sw.phase === "day");
          assert(!(!hasNightWindow || !hasDayWindow), `ID ${idStr}: monthly/multi-day post-obligatory-prayer practice requires dual phase-tagged windows[] ('night' and 'day')`);
        }
      }

      // 2. Daily sunrise-sunset invariant
      if (
        w.recurrence === "daily" &&
        SUNRISE_WORDING_RE.test(combinedTimingText) &&
        SUNSET_WORDING_RE.test(combinedTimingText)
      ) {
        const subWindows = Array.isArray(w.windows) ? w.windows : [];
        const hasSunriseAnchor = subWindows.some(
          sw => sw && (sw.start_anchor === "sunrise" || sw.end_anchor === "sunrise")
        );
        const hasSunsetAnchor = subWindows.some(
          sw => sw && (sw.start_anchor === "sunset" || sw.end_anchor === "sunset")
        );
        assert(!(!hasSunriseAnchor || !hasSunsetAnchor),  `ID ${idStr}: daily sunrise-and-sunset practice must provide windows[] containing both a sunrise anchor and a sunset anchor` );
      }

      // 3. Annual prayer-anchored invariant
      if (
        w.recurrence === "annual" &&
        (ANNUAL_PRAYER_WINDOW_TITLE_RE.test(title) || CANONICAL_ANNUAL_PRAYER_ANCHORED_IDS.has(item.id))
      ) {
        const hasSpecificPrayerTriggers = Array.isArray(w.prayer_triggers) && w.prayer_triggers.length > 0;
        const hasSpecificSubWindow =
          Array.isArray(w.windows) &&
          w.windows.some(sw => sw && sw.start_anchor && sw.end_anchor && !isGenericSpan(sw.start_anchor, sw.end_anchor));
        assert(!(isGenericSpan(w.start_anchor, w.end_anchor) && !hasSpecificPrayerTriggers && !hasSpecificSubWindow),  `ID ${idStr}: annual prayer-anchored practice cannot rely on generic ${w.start_anchor}->${w.end_anchor} span without specific prayer anchors or prayer_triggers` );
        if (AFTER_MAGHRIB_TITLE_RE.test(title)) {
          const triggers = Array.isArray(w.prayer_triggers) ? w.prayer_triggers : [];
          assert(!(!triggers.includes("maghrib") || w.trigger_position !== "after"),  `ID ${idStr}: annual post-Maghrib practice must declare prayer_triggers including 'maghrib' with trigger_position='after'` );
        }
      }

      // 4. Maghrib-to-Isha, five-prayer, and post-Fajr-and-Maghrib anytime guards (scoped to non-excluded practices)
      if (item.schedule_mode !== "excluded" && w.recurrence === "anytime") {
        const anytimeTimingCorpus = [
          title,
          typeof item.arabic_text === "string" ? item.arabic_text : "",
          typeof item.guide?.performance === "string" ? item.guide.performance : "",
          typeof item.fadila === "string" ? item.fadila : ""
        ].join(" ");
        assert(!(MAGHRIB_TO_ISHA_WORDING_RE.test(anytimeTimingCorpus)),  `ID ${idStr}: practice prescribing 'بين المغرب والعشاء' cannot use recurrence='anytime'` );
        assert(!(FIVE_PRAYER_DAILY_WORDING_RE.test(anytimeTimingCorpus)),  `ID ${idStr}: practice prescribing five-prayer daily timing cannot use recurrence='anytime'` );
        assert(!(FAJR_AND_MAGHRIB_DAILY_WORDING_RE.test(anytimeTimingCorpus)),  `ID ${idStr}: practice prescribing post-Fajr-and-Maghrib daily timing cannot use recurrence='anytime'` );
        assert(!(labelAr.includes("قبل النوم")),  `ID ${idStr}: bedtime practice ('قبل النوم') cannot use recurrence='anytime'` );
        if (item.entry_kind === "practice") {
          const strippedAnytimeCorpus = stripArabicDiacritics(anytimeTimingCorpus);
          const weekdayEveMatch = strippedAnytimeCorpus.match(WEEKDAY_EVE_PRESCRIPTION_RE);
          assert(!weekdayEveMatch, `ID ${idStr}: practice prescribing weekday eve '${weekdayEveMatch?.[0]}' cannot use recurrence='anytime'`);
        }
      }

      // 4b. Dual fajr+maghrib daily practices must declare explicit dual windows[] (fajr->sunrise & maghrib->isha)
      if (
        w.recurrence === "daily" &&
        Array.isArray(w.prayer_triggers) &&
        w.prayer_triggers.length === 2 &&
        w.prayer_triggers.includes("fajr") &&
        w.prayer_triggers.includes("maghrib")
      ) {
        const subWins = Array.isArray(w.windows) ? w.windows : [];
        const hasFajrSub = subWins.some(sw => sw && sw.start_anchor === "fajr" && sw.end_anchor === "sunrise");
        const hasMaghribSub = subWins.some(sw => sw && sw.start_anchor === "maghrib" && sw.end_anchor === "isha");
        assert(!(!hasFajrSub || !hasMaghribSub),  `ID ${idStr}: daily fajr+maghrib practice must provide explicit dual windows[] (fajr->sunrise and maghrib->isha)` );
      }

      // 4c. In-sujood obligatory-prayer practices must use trigger_position='during' across all 5 prayers
      if (IN_PRAYER_SUJOOD_RE.test(combinedTimingText)) {
        const triggers = Array.isArray(w.prayer_triggers) ? w.prayer_triggers : [];
        const hasAll5 = ALL_OBLIGATORY_PRAYERS.every(p => triggers.includes(p));
        assert(!(w.trigger_position !== "during" || !hasAll5 || w.start_anchor !== "fajr" || w.end_anchor !== "isha"),  `ID ${idStr}: in-sujood obligatory-prayer practice must use trigger_position='during' across all 5 prayers (fajr->isha)` );
      }

      // 5. Require schedule_mode and schedule_anchor on timed daily practices
      if (item.schedule_mode !== "excluded" && w.recurrence === "daily" && item.schedule_mode !== "anytime") {
        assert(!(item.schedule_mode !== "timed" || typeof item.schedule_anchor !== "string" || !item.schedule_anchor.trim()),  `ID ${idStr}: timed daily practice must declare schedule_mode='timed' and a non-empty schedule_anchor (got mode=${JSON.stringify(item.schedule_mode)}, anchor=${JSON.stringify(item.schedule_anchor)})` );
      }
    }
  }

  // Reference notes must remain anytime with no calendar_rules
  for (const item of full) {
    if (item.entry_kind === "reference_note") {
      const ew = timing[String(item.id)];
      assert(!(!ew || ew.recurrence !== "anytime"), `ID ${item.id} (reference_note): must have execution_window.recurrence === "anytime" (got ${JSON.stringify(ew?.recurrence)})`);
      assert(item.calendar_rules === undefined, `ID ${item.id} (reference_note): must not have calendar_rules`);
    }
  }

  // Declarative per-ID canonical timing-window regression rules
  const hasAll5 = ew => Array.isArray(ew?.prayer_triggers) && ALL_OBLIGATORY_PRAYERS.every(p => ew.prayer_triggers.includes(p));
  const resolvedBuckets = resolveDatasets(datasets, ["buckets"]).buckets ?? {};
  const weekdayBuckets = resolvedBuckets.weekday ?? {};
  const hijriMonthBuckets = resolvedBuckets.hijri_month ?? {};
  const TIMING_WINDOW_RULES = [
    {
      ids: ["51"], ew: { is_eve: true }, labelIncludes: ["ليلة الجمعة", "شعبان"],
      check: (_it, ew) => Array.isArray(ew?.dates) && ew.dates.some(d => d?.hijri_month === 8 && d.hijri_day === 15),
      msg: (_id, _it, ew) => `ID 51 (Dua Kumayl): label_ar must name Friday eve & 15 Sha'ban eve and execution_window.dates must include 8-15 (got ${JSON.stringify(ew)})`
    },
    {
      ids: ["304"], ew: { is_eve: false }, labelIncludes: ["الجمعة", "الفطر", "الأضحى", "الغدير"],
      check: (_it, ew) => Array.isArray(ew?.dates) && ew.dates.some(d => d?.hijri_month === 10 && d.hijri_day === 1) &&
        ew.dates.some(d => d?.hijri_month === 12 && Array.isArray(d.hijri_days) && d.hijri_days.includes(10) && d.hijri_days.includes(18)),
      msg: (_id, _it, ew) => `ID 304 (Dua al-Nudbah): label_ar must name Friday & the three Eids and execution_window.dates must include 10-1, 12-10, 12-18 (got ${JSON.stringify(ew)})`
    },
    {
      ids: ["52"], ew: { recurrence: "daily" }, check: (_it, ew) => Array.isArray(ew?.windows) && ew.windows.length >= 2,
      msg: () => "ID 52 (Dua al-Asharat): must have daily recurrence with morning and evening windows[]"
    },
    {
      ids: ["56"], ew: { recurrence: "annual", hijri_month: 9, include_eve: true },
      check: (_it, ew) => ew?.hijri_day_range?.start === 13 && ew?.hijri_day_range?.end === 15,
      msg: () => "ID 56 (Dua al-Mujir): must have annual 13-15 Ramadan (day and eve) execution_window"
    },
    {
      ids: ["58"], ew: { recurrence: "annual", hijri_month: 9, is_eve: true },
      check: (_it, ew) => JSON.stringify(ew?.hijri_days) === "[19,21,23]",
      msg: () => "ID 58 (Dua al-Jawshan al-Kabir): must have annual 19, 21, 23 Ramadan eves execution_window"
    },
    {
      ids: ["104", "131", "132", "133", "134"], labelIncludes: ["بعد كل صلاة مفروضة"],
      msg: (id, _it, ew) => `ID ${id}: annual post-prayer label_ar must include "(بعد كل صلاة مفروضة)" (got ${JSON.stringify(ew?.label_ar)})`
    },
    {
      ids: ["150"], labelIncludes: ["بعد صلاة المغرب"],
      msg: (_id, _it, ew) => `ID 150: annual post-Maghrib label_ar must include "(بعد صلاة المغرب)" (got ${JSON.stringify(ew?.label_ar)})`
    },
    {
      ids: ["211"], item: { entry_kind: "practice", temporal: "سنوي / أشهر محددة", subtemporal: "السنة الشمسية" },
      ew: { recurrence: "annual", solar_month: 4, start_anchor: "sunrise", end_anchor: "sunset" },
      check: (it, ew) => {
        const cr = Array.isArray(it?.calendar_rules) ? it.calendar_rules[0] : null;
        return cr?.type === "solar_date" && cr.start_month === 4 && cr.start_day === 14 && cr.end_month === 5 && cr.end_day === 13 &&
          ew?.solar_range?.start_month === 4 && ew.solar_range.start_day === 14 && ew.solar_range.end_month === 5 && ew.solar_range.end_day === 13;
      },
      msg: (_id, it, ew) => `ID 211 (Nisan water practice): must be annual solar_range 4-14..5-13 with matching calendar_rules (got kind=${JSON.stringify(it?.entry_kind)}, ew=${JSON.stringify(ew)}, cr=${JSON.stringify(it?.calendar_rules)})`
    },
    {
      ids: ["182"],
      ew: {
        recurrence: "annual",
        hijri_month: 12,
        phase: "day",
        is_eve: false,
        eve_dates: undefined,
        prayer_triggers: undefined,
        trigger_position: "after",
        start_anchor: "fajr",
        end_anchor: "sunrise",
        start_offset_mins: 0,
        end_offset_mins: 0,
        label_ar: "سنوي • أيام 1 إلى 9 ذي الحجة (بعد فريضة الصبح، وقبل المغرب في الأيام 1 إلى 8 حتى عصر يوم عرفة)"
      },
      check: (it, ew) => {
        const w = Array.isArray(ew?.windows) ? ew.windows : [];
        const cr = Array.isArray(it?.calendar_rules) ? it.calendar_rules : [];
        return ew?.hijri_day_range?.start === 1 && ew?.hijri_day_range?.end === 9 &&
          w.length === 2 &&
          w[0]?.start_anchor === "fajr" && w[0]?.end_anchor === "sunrise" && w[0]?.prayer_trigger === "fajr" &&
          w[0]?.hijri_day_range?.start === 1 && w[0]?.hijri_day_range?.end === 9 &&
          w[1]?.start_anchor === "sunset" && w[1]?.end_anchor === "maghrib" && w[1]?.start_offset_mins === -15 &&
          w[1]?.hijri_day_range?.start === 1 && w[1]?.hijri_day_range?.end === 8 &&
          cr.length === 1 &&
          cr.some(r => r?.type === "hijri_date" && r.month === 12 && r.start_day === 1 && r.end_day === 9 && !r.is_eve);
      },
      msg: (_id, it, ew) => `ID 182 (1-9 Dhu al-Hijjah Imam al-Sadiq dua): expected daytime-only Fajr (days 1-9, prayer_trigger='fajr') + pre-Maghrib sunset-15m->maghrib (days 1-8) windows with no eve_dates or prayer_triggers (got ew=${JSON.stringify(ew)}, cr=${JSON.stringify(it?.calendar_rules)})`
    },
    {
      ids: ["39", "391", "396", "397", "398", "399", "400", "412", "425"],
      item: { entry_kind: "reference_note" },
      ew: { recurrence: "anytime", prayer_triggers: undefined, trigger_position: undefined, windows: undefined },
      msg: (id, it, ew) => `ID ${id} (virtue reference_note): must remain entry_kind="reference_note" with recurrence="anytime" and no narrow windows or prayer_triggers (got kind=${JSON.stringify(it?.entry_kind)}, ew=${JSON.stringify(ew)})`
    },
    {
      ids: ["503"], item: { temporal: "يومي / أوقات اليوم", schedule_mode: "timed", schedule_anchor: "maghrib" },
      ew: { recurrence: "daily", start_anchor: "maghrib", end_anchor: "isha" },
      check: (_it, ew) => Array.isArray(ew?.prayer_triggers) && ew.prayer_triggers.includes("maghrib"),
      msg: (_id, it, ew) => `ID 503 (Salat al-Wasiyyah): expected daily timed maghrib->isha schedule with prayer_triggers=['maghrib'] (got temporal=${JSON.stringify(it?.temporal)}, mode=${JSON.stringify(it?.schedule_mode)}, anchor=${JSON.stringify(it?.schedule_anchor)}, ew=${JSON.stringify(ew)})`
    },
    {
      ids: ["121"], ew: { recurrence: "annual", hijri_month: 8, all_month: true, include_eve: true, phase: "both" },
      check: (_it, ew) => {
        const w = Array.isArray(ew?.windows) ? ew.windows : [];
        return w.some(sw => sw?.phase === "night" && sw.start_anchor === "sunset" && sw.end_anchor === "next_fajr") &&
          w.some(sw => sw?.phase === "day" && sw.start_anchor === "fajr" && sw.end_anchor === "sunset");
      },
      msg: (_id, _it, ew) => `ID 121 (Al-Munajat al-Sha'baniyyah): expected annual all-month Sha'ban with include_eve=true, phase='both', and dual night/day windows (got ${JSON.stringify(ew)})`
    },
    {
      ids: ["120"], ew: { recurrence: "annual", hijri_month: 8, all_month: true, phase: "both", is_eve: false, label_ar: "سنوي • طوال أيام شهر شعبان وليلة 15 شعبان" },
      check: (_it, ew) => {
        const w = Array.isArray(ew?.windows) ? ew.windows : [];
        const sc = Array.isArray(schedule?.["120"]) ? schedule["120"] : [];
        return ew?.include_eve !== true &&
          Array.isArray(ew?.eve_dates) && ew.eve_dates.some(d => d?.hijri_month === 8 && d.hijri_day === 15) &&
          w.some(sw => sw?.phase === "night" && sw.start_anchor === "sunset" && sw.end_anchor === "next_fajr") &&
          w.some(sw => sw?.phase === "day" && sw.start_anchor === "dhuhr" && sw.end_anchor === "sunset") &&
          sc.some(r => r?.type === "hijri_month" && r.month === 8 && r.is_eve !== true && r.include_eve !== true) &&
          sc.some(r => r?.type === "hijri_date" && r.month === 8 && Array.isArray(r.days) && r.days.includes(15) && r.is_eve === true);
      },
      msg: (_id, _it, ew) => `ID 120 (Shaban Salawat): expected mixed-phase annual Sha'ban (all-month daytime dhuhr->sunset + 15 Sha'ban eve sunset->next_fajr, is_eve=false, no include_eve) (got ew=${JSON.stringify(ew)}, rules=${JSON.stringify(schedule?.["120"])})`
    },
    {
      ids: ["143"], item: { schedule_mode: "excluded", canonical_id: 142, calendar_rules: undefined, temporal: "سنوي / أشهر محددة", subtemporal: "رمضان" },
      ew: { recurrence: "annual", start_anchor: "last_third", end_anchor: "next_fajr" },
      check: (_it, ew) => schedule?.["143"] === undefined && Boolean(timing["142"]) && JSON.stringify(ew) === JSON.stringify(timing["142"]),
      msg: (_id, it, ew) => `ID 143 (duplicate Dua Abi Hamzah): must remain schedule_mode='excluded', canonical_id=142, no calendar_rules, with Ramadan Sahar timing parity matching ID 142 (got temporal=${JSON.stringify(it?.temporal)}, subtemporal=${JSON.stringify(it?.subtemporal)}, mode=${JSON.stringify(it?.schedule_mode)}, canonical_id=${JSON.stringify(it?.canonical_id)}, ew=${JSON.stringify(ew)})`
    },
    {
      ids: ["95"], item: { entry_kind: "practice", temporal: "سنوي / أشهر محددة", subtemporal: "رجب", schedule_mode: "anytime" },
      ew: { recurrence: "annual", hijri_month: 7, all_month: true, is_eve: false, start_anchor: "sunrise", end_anchor: "sunset" },
      check: it => Array.isArray(it?.calendar_rules) && it.calendar_rules.some(r => r?.type === "hijri_month" && r.month === 7),
      msg: (_id, it, ew) => `ID 95 (Rajab daily tasbih practice): expected all-month Rajab anytime practice (got kind=${JSON.stringify(it?.entry_kind)}, mode=${JSON.stringify(it?.schedule_mode)}, rules=${JSON.stringify(it?.calendar_rules)}, ew=${JSON.stringify(ew)})`
    },
    {
      ids: ["419", "420"], item: { schedule_mode: "timed" }, ew: { recurrence: "daily", trigger_position: "after" },
      check: (_it, ew) => hasAll5(ew),
      msg: (id, it, ew) => `ID ${id}: expected daily timed all-5-prayers post-prayer schedule (got mode=${JSON.stringify(it?.schedule_mode)}, ew=${JSON.stringify(ew)})`
    },
    {
      ids: ["577", "638"], item: { schedule_mode: "timed", schedule_anchor: "fajr" }, ew: { recurrence: "daily", trigger_position: "during", start_anchor: "fajr", end_anchor: "isha" },
      check: (_it, ew) => hasAll5(ew),
      msg: (id, it, ew) => `ID ${id} (in-prayer obligatory dua): expected daily timed all-5-prayers with trigger_position='during' and fajr->isha (got mode=${JSON.stringify(it?.schedule_mode)}, ew=${JSON.stringify(ew)})`
    },
    {
      ids: ["552"], item: { temporal: "يومي / أوقات اليوم", schedule_mode: "timed", schedule_anchor: "fajr" }, ew: { recurrence: "daily", trigger_position: "after" },
      check: (_it, ew) => !(Array.isArray(ew?.prayer_triggers) && ew.prayer_triggers.length > 0) && Array.isArray(ew?.windows) && ew.windows.length === 2,
      msg: (id, it, ew) => `ID ${id}: expected daily timed dual-window schedule with trigger_position='after' and no prayer_triggers (got mode=${JSON.stringify(it?.schedule_mode)}, ew=${JSON.stringify(ew)})`
    },
    {
      ids: ["445"], item: { schedule_mode: "timed", schedule_anchor: "layl" }, ew: { recurrence: "daily", start_anchor: "midnight", end_anchor: "next_fajr" },
      msg: (_id, it, ew) => `ID 445 (Salat al-Layl): expected daily timed layl midnight->next_fajr (got mode=${JSON.stringify(it?.schedule_mode)}, anchor=${JSON.stringify(it?.schedule_anchor)}, ew=${JSON.stringify(ew)})`
    },
    {
      ids: ["466", "468"], item: { schedule_mode: "anytime" }, ew: { recurrence: "daily", start_anchor: "fajr", end_anchor: "sunset" },
      msg: (id, it, ew) => `ID ${id}: expected daily anytime fajr->sunset (got mode=${JSON.stringify(it?.schedule_mode)}, ew=${JSON.stringify(ew)})`
    },
    {
      ids: ["427"], item: { temporal: "يومي / أوقات اليوم", schedule_mode: "timed", schedule_anchor: "fajr" }, ew: { recurrence: "daily", trigger_position: "after" },
      check: (_it, ew) => hasAll5(ew),
      msg: (_id, it, ew) => `ID 427: expected daily timed all-5-prayers post-prayer schedule (got temporal=${JSON.stringify(it?.temporal)}, mode=${JSON.stringify(it?.schedule_mode)}, anchor=${JSON.stringify(it?.schedule_anchor)}, ew=${JSON.stringify(ew)})`
    },
    {
      ids: ["429"], item: { temporal: "يومي / أوقات اليوم", schedule_mode: "timed", schedule_anchor: "fajr" }, ew: { recurrence: "daily", trigger_position: "after" },
      check: (_it, ew) => Array.isArray(ew?.prayer_triggers) && ew.prayer_triggers.length === 2 && ew.prayer_triggers.includes("fajr") && ew.prayer_triggers.includes("maghrib"),
      msg: (id, it, ew) => `ID ${id}: expected daily timed fajr+maghrib post-prayer schedule (got temporal=${JSON.stringify(it?.temporal)}, mode=${JSON.stringify(it?.schedule_mode)}, anchor=${JSON.stringify(it?.schedule_anchor)}, ew=${JSON.stringify(ew)})`
    },
    {
      ids: ["542"], item: { schedule_mode: "anytime", schedule_anchor: null }, ew: { recurrence: "daily" },
      check: (_it, ew) => !(Array.isArray(ew?.prayer_triggers) && ew.prayer_triggers.length > 0),
      msg: (id, it, ew) => `ID ${id}: expected daily anytime schedule in أعمال اليوم (got mode=${JSON.stringify(it?.schedule_mode)}, anchor=${JSON.stringify(it?.schedule_anchor)}, ew=${JSON.stringify(ew)})`
    },
    {
      ids: ["561", "672", "674"], item: { schedule_mode: "anytime", schedule_anchor: null }, ew: { recurrence: "daily", start_anchor: "isha", end_anchor: "next_fajr" },
      check: (_it, ew) => !(Array.isArray(ew?.prayer_triggers) && ew.prayer_triggers.length > 0),
      msg: (id, it, ew) => `ID ${id}: expected daily anytime bedtime schedule in أعمال ومناسبات اليوم (got mode=${JSON.stringify(it?.schedule_mode)}, anchor=${JSON.stringify(it?.schedule_anchor)}, ew=${JSON.stringify(ew)})`
    },
    {
      ids: ["431", "432"], item: { schedule_mode: "anytime" }, ew: { recurrence: "daily", start_anchor: "fajr", end_anchor: "sunrise" },
      msg: (id, _it, ew) => `ID ${id}: expected daily anytime fajr->sunrise window (got ${JSON.stringify(ew)})`
    },
    {
      ids: ["542"], item: { schedule_mode: "anytime" }, ew: { recurrence: "daily", start_anchor: "fajr", end_anchor: "isha" },
      msg: (_id, _it, ew) => `ID 542: expected daily anytime fajr->isha window (got ${JSON.stringify(ew)})`
    },
    {
      ids: ["139"], item: { schedule_mode: "excluded", canonical_id: 176, calendar_rules: undefined },
      check: (_it, ew) => Boolean(timing["176"]) && JSON.stringify(ew) === JSON.stringify(timing["176"]),
      msg: () => "ID 139: excluded duplicate must match canonical ID 176 execution_window with no calendar_rules"
    },
    {
      ids: ["405", "406", "407", "480", "505"], ew: { recurrence: "anytime" },
      check: it => Boolean(it) && !it.schedule_mode,
      msg: id => `ID ${id}: must stay off the times page (recurrence='anytime' with no schedule_mode)`
    },
    {
      ids: ["20"], item: { schedule_mode: "excluded", canonical_id: 35, calendar_rules: undefined },
      check: (_it, ew) => Boolean(timing["35"]) && JSON.stringify(ew) === JSON.stringify(timing["35"]),
      msg: () => "ID 20: excluded duplicate must match canonical ID 35 execution_window with no calendar_rules"
    },
    {
      ids: ["555"], item: { schedule_mode: "excluded", canonical_id: 447, calendar_rules: undefined },
      ew: { recurrence: "daily", start_anchor: "fajr", end_anchor: "sunrise", start_offset_mins: 14, windows: undefined },
      msg: (_id, _it, ew) => `ID 555: excluded duplicate of ID 447 must keep single morning window (fajr +14m -> sunrise) with no dual windows[] (got ${JSON.stringify(ew)})`
    },
    {
      ids: ["573"], ew: { recurrence: "daily", trigger_position: "before", start_anchor: "dhuhr", end_anchor: "asr", start_offset_mins: 0, end_offset_mins: 0, label_ar: "يومي • عند الزوال بعد صلاة الزوال وقبل صلاة الظهر" },
      check: (_it, ew) => Array.isArray(ew?.prayer_triggers) && ew.prayer_triggers.length === 1 && ew.prayer_triggers[0] === "dhuhr",
      msg: (_id, _it, ew) => `ID 573: must use trigger_position='before' on dhuhr..asr with 0 offsets and pre-Dhuhr label (got ${JSON.stringify(ew)})`
    },
    {
      ids: ["125"], ew: { hijri_month: 8, is_eve: true },
      check: (_it, ew) => ew?.hijri_day_range?.start === 13 && ew?.hijri_day_range?.end === 15,
      msg: (_id, _it, ew) => `ID 125: must cover Sha'ban 13-15 eve (got ${JSON.stringify(ew)})`
    },
    {
      ids: ["110"], ew: { hijri_month: 7, is_eve: false },
      check: (_it, ew) => ew?.hijri_day_range?.start === 13 && ew?.hijri_day_range?.end === 15,
      msg: (_id, _it, ew) => `ID 110: must cover Rajab 13-15 daytime (got ${JSON.stringify(ew)})`
    },
    {
      ids: ["175"], ew: { hijri_month: 9, hijri_last_day: true, hijri_day: undefined, is_eve: false },
      msg: (_id, _it, ew) => `ID 175: must use hijri_last_day=true for Ramadan (month 9) instead of hijri_day=30 (got ${JSON.stringify(ew)})`
    },
    {
      ids: ["262"], ew: { hijri_month: 12, hijri_day: 9, include_eve: true, phase: "both" },
      msg: (_id, _it, ew) => `ID 262: must set include_eve=true and phase='both' on 9 Dhu al-Hijjah (got ${JSON.stringify(ew)})`
    },
    {
      ids: ["96"], ew: { recurrence: "annual", hijri_month: 7, all_month: true, is_eve: false, include_eve: true, phase: "both", start_anchor: "fajr", end_anchor: "sunset" },
      check: (_it, ew) => {
        const w = Array.isArray(ew?.windows) ? ew.windows : [];
        const eveIds = hijriMonthBuckets["7"]?.eve_after_sunset ?? [];
        return w.some(sw => sw?.phase === "night" && sw.start_anchor === "sunset" && sw.end_anchor === "next_fajr") &&
          w.some(sw => sw?.phase === "day" && sw.start_anchor === "fajr" && sw.end_anchor === "sunset") &&
          eveIds.includes(96);
      },
      msg: (_id, _it, ew) => `ID 96 (Rajab shared deeds): expected include_eve=true, phase='both', fajr->sunset + sunset->next_fajr dual windows, and hijri_month['7'].eve_after_sunset membership (got ${JSON.stringify(ew)})`
    },
    {
      ids: ["119"], ew: { recurrence: "annual", hijri_month: 8, all_month: true, is_eve: false, include_eve: true, phase: "both", start_anchor: "fajr", end_anchor: "sunset" },
      check: (_it, ew) => {
        const w = Array.isArray(ew?.windows) ? ew.windows : [];
        const eveIds = hijriMonthBuckets["8"]?.eve_after_sunset ?? [];
        return w.some(sw => sw?.phase === "night" && sw.start_anchor === "sunset" && sw.end_anchor === "next_fajr") &&
          w.some(sw => sw?.phase === "day" && sw.start_anchor === "fajr" && sw.end_anchor === "sunset") &&
          eveIds.includes(119);
      },
      msg: (_id, _it, ew) => `ID 119 (Sha'ban shared deeds): expected include_eve=true, phase='both', fajr->sunset + sunset->next_fajr dual windows, and hijri_month['8'].eve_after_sunset membership (got ${JSON.stringify(ew)})`
    }
  ];

  const matchesProps = (obj, spec) => !spec || (Boolean(obj) && Object.entries(spec).every(([k, v]) => obj[k] === v));
  for (const rule of TIMING_WINDOW_RULES) {
    for (const id of rule.ids) {
      const it = fullById.get(id);
      const ew = timing[id];
      const ok = Boolean(ew) &&
        matchesProps(it, rule.item) &&
        matchesProps(ew, rule.ew) &&
        (!rule.labelIncludes || rule.labelIncludes.every(s => typeof ew.label_ar === "string" && ew.label_ar.includes(s))) &&
        (!rule.check || rule.check(it, ew));
      if (!ok) errors.push(rule.msg(id, it, ew));
    }
  }
  assert(!(ANNUAL_PRAYER_WINDOW_TITLE_RE.test(fullById.get("182")?.title || "")), "ID 182 title ('إلى عصر يوم عرفة') must not match ANNUAL_PRAYER_WINDOW_TITLE_RE");
  for (const [wpId, expectedDow] of [["704", 6], ["705", 0], ["706", 1], ["707", 2], ["708", 3], ["709", 4], ["710", 5]]) {
    const wpItem = fullById.get(wpId);
    const wpEw = timing[wpId];
    const bucket = Array.isArray(weekdayBuckets[String(expectedDow)]?.daytime) ? weekdayBuckets[String(expectedDow)].daytime : [];
    assert(!(!wpItem || wpItem.schedule_mode !== "anytime" || wpItem.schedule_anchor !== null || !wpEw || wpEw.recurrence !== "weekly" || !Array.isArray(wpEw.weekdays) || wpEw.weekdays.length !== 1 || wpEw.weekdays[0] !== expectedDow || !bucket.includes(Number(wpId))), `ID ${wpId}: expected weekly weekday=${expectedDow} prayer in schedule and buckets.weekday[${expectedDow}]`);
  }

  return validatorResult("timing-windows", errors, `${Object.keys(timing).length} execution windows validated across schema and schedule eve flags`);
}

// === PART 2: Devotional Timing Accuracy & Runtime Behavior ===
const NAJAF_COORDS = Object.freeze({ lat: 32.0, lng: 44.336 });
const NAJAF_ENV = Object.freeze({
  coords: NAJAF_COORDS,
  location: { lat: NAJAF_COORDS.lat, lng: NAJAF_COORDS.lng, cityAr: "النجف الأشرف", countryAr: "العراق", tz: BAGHDAD_TZ, source: "manual" },
  cityTimeZone: BAGHDAD_TZ
});

async function validateDevotionalTimingAccuracy(datasets) {
  const { errors, assert } = createAssert();
  const { full, buckets } = resolveDatasets(datasets, ["full", "buckets"]);
  const catalogDs = { full, buckets };

  // 1. Cross-tab alertPrefs sync reschedules alert timer & syncs SW
  {
    const ls = createMockStorage();
    const { doc } = createMockDocument({ page: "times", elements: ["notifBtn", "notifIcon", "snack", "snackMsg"] });
    const scheduleCalls = [];
    const swMessages = [];
    await withCatalogEnv(
      catalogDs,
      {
        frames: true,
        globals: {
          document: doc,
          localStorage: ls,
          Notification: { permission: "granted" },
          navigator: { serviceWorker: createMockServiceWorker({ onPostMessage: msg => swMessages.push(msg) }) }
        },
        stateOverrides: {
          hijri: { year: 1448, month: 2, day: 6 },
          activeTab: "times"
        },
        coreHooks: {
          scheduleNextStationAlert: (now, stations) => { scheduleCalls.push({ now, count: stations.length }); },
          syncScheduleToServiceWorker: (now, stations, force) => { swMessages.push({ type: "SYNC_DIRECT", count: stations.length, force }); return {}; },
          syncAlertPrefsUI: () => {},
          renderWorshipTimes: () => {}
        }
      },
      async ({ frames }) => {
        ls.setItem(ALERT_PREFS_KEY, JSON.stringify({ enabled: false }));
        handleCrossTabStorageEvent({ key: ALERT_PREFS_KEY, storageArea: ls });
        frames.flush();
        await Promise.resolve();
        assert(scheduleCalls.length === 1 && scheduleCalls[0].count === 0, "Fix 1: cross-tab alertPrefs disable must immediately clear/reschedule nextStationAlertTimer with []");
        assert(swMessages.some(m => m && ((m.type === "SYNC_DIRECT" && m.count === 0 && m.force === true) || (m.type === "SYNC_PRAYER_SCHEDULE" && Array.isArray(m.schedule?.stations) && m.schedule.stations.length === 0))), "Fix 1: cross-tab alertPrefs disable must sync empty schedule to SW");

        ls.setItem(ALERT_PREFS_KEY, JSON.stringify({ enabled: true, preAlertMinutes: 10 }));
        handleCrossTabStorageEvent({ key: ALERT_PREFS_KEY, storageArea: ls });
        frames.flush();
        await Promise.resolve();
        assert(scheduleCalls.length === 2 && scheduleCalls[1].count > 0, "Fix 1: cross-tab alertPrefs re-enable must reschedule nextStationAlertTimer with fresh core stations");
        assert(swMessages.some(m => m && m.type === "SYNC_DIRECT" && m.count > 0 && m.force === true), "Fix 1: cross-tab alertPrefs re-enable must force SW schedule sync");
      }
    );
  }

  // 2. invalidateWorshipCache clears state.stations so tracker/alerts never reuse stale stations
  withCatalogEnv(
    catalogDs,
    {
      stateOverrides: {
        hijri: { year: 1448, month: 2, day: 6 }
      }
    },
    () => {
      const built = buildWorshipStations(new Date("2026-07-21T09:00:00Z"));
      state.stations = built;
      state.stationsDayKey = "1448-02-06";
      invalidateWorshipCache();
      assert(state.stations.length === 0 && state.stationsDayKey === null, "Fix 2: invalidateWorshipCache must clear state.stations and state.stationsDayKey");
    }
  );

  // 3. Imsakiyah computeMonthlyTimetable honors passed hijriOffset; syncHijriRollover & cross-tab hijriOffset clear cache & refresh open modal
  {
    const ls = createMockStorage();
    const { doc } = createMockDocument({ page: "times", elements: ["hijriDateLabel", "hijriOffsetBadge", "hijriOffsetBtn", "snack", "snackMsg"] });
    let cacheCleared = 0;
    let modalRefreshed = 0;
    withWorshipEnv(
      {
        frames: true,
        timers: true,
        globals: {
          document: doc,
          localStorage: ls
        },
        calcSettings: { ...DEFAULT_CALC_SETTINGS },
        stateOverrides: {
          hijriOffset: 0,
          hijri: { year: 1447, month: 9, day: 10 },
          activeTab: "times",
          activeModal: { isMonthlyTimetable: true, year: 1447, month: 9 }
        },
        lazyHooks: {
          clearMonthlyTimetableCache: () => { cacheCleared++; clearMonthlyTimetableCache(); },
          renderMonthlyTimetableBody: () => { modalRefreshed++; }
        },
        coreHooks: {
          renderWorshipTimes: () => {}
        },
        cleanup() {
          clearMonthlyTimetableCache();
        }
      },
      ({ frames }) => {
        clearMonthlyTimetableCache();
        const refNow = new Date("2026-02-28T09:00:00Z");
        const t0 = computeMonthlyTimetable({ year: 1447, month: 9, coords: BAGHDAD_COORDS, calcSettings: DEFAULT_CALC_SETTINGS, timeZone: BAGHDAD_TZ, todayHijri: { year: 1447, month: 9, day: 10 }, hijriOffset: 0, now: refNow });
        const t2 = computeMonthlyTimetable({ year: 1447, month: 9, coords: BAGHDAD_COORDS, calcSettings: DEFAULT_CALC_SETTINGS, timeZone: BAGHDAD_TZ, todayHijri: { year: 1447, month: 9, day: 10 }, hijriOffset: 2, now: refNow });
        const day0 = Date.UTC(t0.rows[0].civil.year, t0.rows[0].civil.month - 1, t0.rows[0].civil.day);
        const day2 = Date.UTC(t2.rows[0].civil.year, t2.rows[0].civil.month - 1, t2.rows[0].civil.day);
        assert((day0 - day2) / 86400000 === 2, `Fix 3: computeMonthlyTimetable hijriOffset=2 must shift Gregorian dates by -2 days relative to offset=0 (got ${(day0 - day2) / 86400000})`);

        // Sunset-to-sunset evening alignment: row 1 & standard Baghdad days + hijriOffset shifts
        const verifySunsetToSunsetRow = (row, coords, timeZone, label) => {
          const dayNoon = TzDate.civilDateToZonedNoon(row.civil, timeZone);
          const prevNoon = TzDate.shiftCalendarDate(dayNoon, -1, timeZone);
          const prevDaySched = PrayerTiming.computePrayerTimes(coords, prevNoon, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone });
          const curDaySched = PrayerTiming.computePrayerTimes(coords, dayNoon, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone });
          assert(row.maghrib.getTime() === prevDaySched.pt.maghrib.getTime(), `${label}: maghrib must come from preceding evening G-1`);
          assert(row.isha.getTime() === prevDaySched.pt.isha.getTime(), `${label}: isha must come from preceding evening G-1`);
          assert(row.midnight.getTime() === curDaySched.ongoingNight.middleOfTheNight.getTime(), `${label}: midnight must match ongoingNight.middleOfTheNight`);
          assert(row.maghrib <= row.isha && row.isha < row.midnight && row.midnight < row.imsak && row.imsak < row.fajr && row.fajr < row.sunrise && row.sunrise < row.dhuhr, `${label}: row times must follow sunset-to-sunset order`);
        };
        verifySunsetToSunsetRow(t0.rows[0], BAGHDAD_COORDS, BAGHDAD_TZ, "Imsakiyah Baghdad row 1 (offset=0)");
        verifySunsetToSunsetRow(t0.rows[14], BAGHDAD_COORDS, BAGHDAD_TZ, "Imsakiyah Baghdad row 15 (offset=0)");
        verifySunsetToSunsetRow(t2.rows[0], BAGHDAD_COORDS, BAGHDAD_TZ, "Imsakiyah Baghdad row 1 (offset=+2)");

        // DST spring-forward regression: 2026-03-08 in America/New_York
        const nyCoords = { lat: 40.7128, lng: -74.006 };
        const nyTz = "America/New_York";
        const nyRamadan = computeMonthlyTimetable({ year: 1447, month: 9, coords: nyCoords, calcSettings: DEFAULT_CALC_SETTINGS, timeZone: nyTz, todayHijri: { year: 1447, month: 9, day: 18 }, hijriOffset: 0, now: refNow });
        verifySunsetToSunsetRow(nyRamadan.rows[0], nyCoords, nyTz, "Imsakiyah NY row 1");
        const dstRow = nyRamadan.rows.find(r => r.civil.key === "2026-03-08");
        assert(Boolean(dstRow), "Imsakiyah NY Ramadan 1447 must include DST spring-forward date 2026-03-08");
        if (dstRow) {
          verifySunsetToSunsetRow(dstRow, nyCoords, nyTz, "Imsakiyah NY 2026-03-08 DST spring-forward");
          const dstSameDay = PrayerTiming.computePrayerTimes(nyCoords, TzDate.civilDateToZonedNoon(dstRow.civil, nyTz), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: nyTz });
          assert(dstRow.maghrib.getTime() !== dstSameDay.pt.maghrib.getTime(), "Imsakiyah NY 2026-03-08 maghrib must not use post-DST same-day evening");
        }

        state.hijri = { year: 1447, month: 9, day: 1 };
        const rolled = syncHijriRollover(new Date("2026-03-10T09:00:00Z"));
        assert(rolled === true && cacheCleared >= 1 && modalRefreshed >= 1, "Fix 3: syncHijriRollover must clear monthly timetable cache and refresh open Imsakiyah modal");

        const prevCleared = cacheCleared;
        const prevRefreshed = modalRefreshed;
        ls.setItem(HIJRI_OFFSET_KEY, "1");
        handleCrossTabStorageEvent({ key: HIJRI_OFFSET_KEY, storageArea: ls });
        frames.flush();
        assert(cacheCleared > prevCleared && modalRefreshed > prevRefreshed, "Fix 3: cross-tab hijriOffset sync must clear monthly timetable cache and refresh open Imsakiyah modal");
      }
    );
  }

  // 4, 6, 7. Ramadan Sahar last-third parenting, default Asr/Isha window attachment, and item 461 non-leak into eve_deeds
  withFullCatalogWorshipEnv(
    {
      datasets: catalogDs,
      calcSettings: { ...DEFAULT_CALC_SETTINGS },
      stateOverrides: {
        showShuruq: false,
        showAsrFadila: false,
        showIshaOpt: false
      },
      stateKeys: ["hijri"]
    },
    () => {
      // Fix 4: Ramadan Sahar practices (140, 141, 142, 144, 145) stay parented to 'sahar' during entire last third
      const ramBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, new Date("2026-03-10T21:00:00Z"), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
      const lastThirdPlus10 = new Date(ramBase.sunnah.lastThirdOfTheNight.getTime() + 10 * 60000);
      const { core: ramCore, map: ramById } = buildSlice(lastThirdPlus10, { hijri: { year: 1447, month: 9, day: 21 }, invalidate: true });
      const ramSahar = ramCore.find(s => s.id === "sahar");
      assert(ramSahar && lastThirdPlus10 >= ramSahar.time && lastThirdPlus10 <= ramSahar.endTime, "Fix 4: Ramadan sahar core station must be active during lastThirdOfTheNight");
      for (const id of [140, 141, 142, 144, 145]) {
        const st = ramById.get(id);
        assert(st && st.parentStationId === "sahar", `Fix 4: Ramadan last-third ID ${id} must parent to 'sahar' (got ${JSON.stringify(st?.parentStationId)})`);
      }

      // Fix 6: Default settings (showAsrFadila=false, showIshaOpt=false) do not shadow Asr/Isha windows
      const sumBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, new Date("2026-06-21T09:00:00Z"), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
      state.hijri = { year: 1448, month: 1, day: 6 };
      const checkParentAt = (ts, ids, expected, label) => {
        const { map } = buildSlice(ts, { invalidate: true });
        for (const id of ids) {
          const st = map.get(id);
          assert(st && st.parentStationId === expected, `Fix 6 (${label}): ID ${id} expected '${expected}', got ${JSON.stringify(st?.parentStationId)}`);
        }
      };
      checkParentAt(new Date(sumBase.pt.dhuhr.getTime() + 20 * 60000), [3, 413, 424, 436, 437], "dhuhr", "dhuhr+20m");
      checkParentAt(new Date(sumBase.pt.asr.getTime() + 20 * 60000), [3, 413, 424, 436, 437], "asr", "asr+20m");
      checkParentAt(new Date(sumBase.pt.maghrib.getTime() + 20 * 60000), [3, 413, 424, 436, 437], "maghrib", "maghrib+20m");
      checkParentAt(new Date(sumBase.pt.isha.getTime() + 20 * 60000), [3, 413, 424, 436, 437], "isha", "isha+20m");
      checkParentAt(new Date(sumBase.pt.asr.getTime() - 2 * 60000), [408, 571, 572], "asr", "asr-2m pre-prayer");
      checkParentAt(new Date(sumBase.pt.isha.getTime() - 2 * 60000), [408, 571, 572], "isha", "isha-2m pre-prayer");

      // Fix 6b: Non-trigger asr/isha anchors & Dua al-Simat (ID 53) under default combined-prayer flags (Baghdad Friday 2026-06-26)
      const friBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, new Date("2026-06-26T09:00:00Z"), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
      state.hijri = { year: 1448, month: 1, day: 11 }; // Friday 11 Muharram 1448
      const dhuhrPlus15 = new Date(friBase.pt.dhuhr.getTime() + 15 * 60000);
      const { map: friDhuhrById } = buildSlice(dhuhrPlus15, { invalidate: true });
      for (const id of [37, 38, 52, 53]) {
        const st = friDhuhrById.get(id);
        const isActiveAtDhuhr = Boolean(st && st.time && st.endTime && dhuhrPlus15 >= st.time && dhuhrPlus15 <= st.endTime);
        assert(!isActiveAtDhuhr, `Fix 6b: Friday ID ${id} must be inactive at Dhuhr+15m under default settings (start=${st?.time?.toISOString()})`);
      }
      const st53 = friDhuhrById.get(53);
      assert(st53 && Math.abs(st53.time.getTime() - (friBase.pt.sunset.getTime() - 60 * 60000)) <= 1000 && Math.abs(st53.endTime.getTime() - friBase.pt.sunset.getTime()) <= 1000, `Fix 6b: ID 53 (Dua al-Simat) must span [sunset-60m, sunset] (got ${st53?.time?.toISOString()}..${st53?.endTime?.toISOString()})`);
      const asrPlus15 = new Date(friBase.pt.asr.getTime() + 15 * 60000);
      const { map: friAsrById } = buildSlice(asrPlus15, { invalidate: true });
      for (const id of [37, 38, 52]) {
        const st = friAsrById.get(id);
        assert(st && asrPlus15 >= st.time && asrPlus15 <= st.endTime, `Fix 6b: Friday ID ${id} must be active at astronomical Asr+15m`);
      }
      const maghribPlus20 = new Date(friBase.pt.maghrib.getTime() + 20 * 60000);
      const { map: friMagById } = buildSlice(maghribPlus20, { invalidate: true });
      for (const id of [444, 558, 559, 560, 561, 675, 696]) {
        const st = friMagById.get(id);
        const isActiveAtMag = Boolean(st && st.time && st.endTime && maghribPlus20 >= st.time && maghribPlus20 <= st.endTime);
        assert(!isActiveAtMag, `Fix 6b: Bedtime ID ${id} must be inactive at Maghrib+20m under default settings`);
      }
      const ishaPlus20 = new Date(friBase.pt.isha.getTime() + 20 * 60000);
      const { map: friIshaById } = buildSlice(ishaPlus20, { invalidate: true });
      for (const id of [444, 558, 559, 560, 561, 675, 696]) {
        const st = friIshaById.get(id);
        assert(st && st.untimed === true && st.parentStationId === "anytime_daily", `Fix 6b: Bedtime ID ${id} must stay in أعمال ومناسبات اليوم (anytime_daily) as untimed, not isha or eve_deeds (got parent=${st?.parentStationId}, untimed=${st?.untimed})`);
      }

      // Fix 7: bedtime/sleep deeds & ordinary untimed deeds stay in anytime_daily, and empty eve_deeds is hidden on ordinary nights
      const ordBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, new Date("2026-07-21T09:00:00Z"), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
      const afterMid = new Date(ordBase.sunnah.middleOfTheNight.getTime() + 30 * 60000);
      const { map: ordById } = buildSlice(afterMid, { hijri: { year: 1448, month: 2, day: 7 }, invalidate: true });
      const st461 = ordById.get(461);
      assert(st461 && st461.parentStationId !== "eve_deeds" && st461.parentStationId === "anytime_daily", `Fix 7: ordinary post-midnight item 461 must live in 'anytime_daily', not 'eve_deeds' (got ${JSON.stringify(st461?.parentStationId)})`);
      const eveList = worshipCache.groupedMafatih?.get("eve_deeds") || [];
      const eveIdSet = new Set(eveList.map(d => d?.rawItem?.id));
      const ordAnytimeSet = new Set((worshipCache.anytimeDeeds || []).map(d => d?.rawItem?.id));
      assert(eveList.length === 0, `Fix 7: eve_deeds must have 0 items on an ordinary night (found ${eveList.length} items)`);
      for (const reqId of [444, 558, 559, 560, 561, 562, 672, 674, 675, 696]) {
        assert(!eveIdSet.has(reqId) && ordAnytimeSet.has(reqId), `Fix 7: bedtime/sleep ID ${reqId} must stay in anytimeDeeds and NOT in eve_deeds on an ordinary night`);
      }

      const filteredWithLayl = WorshipSchedule.filterWorshipSchedule(
        worshipCache.coreStations,
        worshipCache.groupedMafatih,
        worshipCache.anytimeDeeds,
        { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nightPrayer: true }
      );
      assert(!filteredWithLayl.coreStations.some(s => s.id === "eve_deeds"), "Fix 7: empty eve_deeds must stay hidden on an ordinary night");
      assert(!filteredWithLayl.coreStations.some(s => s.id === "sahar"), "Fix 7: empty sahar must stay hidden on an ordinary night");
      const anytimeWithLaylIds = new Set((filteredWithLayl.anytimeDeeds || []).map(d => d.rawItem?.id));
      assert(anytimeWithLaylIds.has(461) && anytimeWithLaylIds.has(562), "Fix 7: IDs 461 and 562 must appear in anytimeDeeds («أعمال ومناسبات اليوم»)");

      const filteredNoAdhkar = WorshipSchedule.filterWorshipSchedule(
        worshipCache.coreStations,
        worshipCache.groupedMafatih,
        worshipCache.anytimeDeeds,
        { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, adhkar: false }
      );
      assert(!filteredNoAdhkar.coreStations.some(s => s.id === "eve_deeds"), "Fix 7: eve_deeds must stay hidden when adhkar is false");

      for (const tc of [
        { label: "2026-03-05T17:00:00Z", date: new Date("2026-03-05T17:00:00Z"), hijri: { year: 1447, month: 9, day: 16 } },
        { label: "2026-03-05T21:30:00Z", date: new Date("2026-03-05T21:30:00Z"), hijri: { year: 1447, month: 9, day: 16 } },
        { label: "2026-03-06T00:30:00Z", date: new Date("2026-03-06T00:30:00Z"), hijri: { year: 1447, month: 9, day: 16 } },
        { label: "2026-07-21 post-midnight", date: afterMid, hijri: { year: 1448, month: 2, day: 7 } }
      ]) {
        buildSlice(tc.date, { hijri: tc.hijri, invalidate: true });
        const filteredDef = WorshipSchedule.filterWorshipSchedule(worshipCache.coreStations, worshipCache.groupedMafatih, worshipCache.anytimeDeeds, WorshipSchedule.DEFAULT_TIMER_FILTERS);
        const visibleCoreIdSet = new Set(filteredDef.coreStations.map(s => s.id));
        const visibleDeedIds = new Set();
        filteredDef.groupedMafatih.forEach((deeds, stId) => {
          assert(visibleCoreIdSet.has(stId), `Fix 7 (${tc.label}): groupedMafatih key '${stId}' must exist in filtered.coreStations`);
          for (const d of deeds) if (d?.rawItem?.id != null) visibleDeedIds.add(d.rawItem.id);
        });
        const anytimeIds = new Set(filteredDef.anytimeDeeds.map(d => d?.rawItem?.id));
        const eveIdsDef = new Set((filteredDef.groupedMafatih.get("eve_deeds") || []).map(d => d?.rawItem?.id));
        assert(anytimeIds.has(461), `Fix 7 (${tc.label}): ID 461 must appear in أعمال اليوم (anytimeDeeds) under DEFAULT_TIMER_FILTERS`);
        assert(anytimeIds.has(562) && !eveIdsDef.has(562), `Fix 7 (${tc.label}): bedtime/wake-up ID 562 must appear in أعمال اليوم (anytimeDeeds) and NOT in eve_deeds under DEFAULT_TIMER_FILTERS`);
        for (const hiddenId of [364, 365, 445, 578, 446]) {
          assert(!visibleDeedIds.has(hiddenId) && !anytimeIds.has(hiddenId), `Fix 7 (${tc.label}): hidden night-prayer/nafila ID ${hiddenId} must not appear under DEFAULT_TIMER_FILTERS`);
        }
        // Zero orphaned groupedMafatih keys across all combinations of nightPrayer, nawafil, taqibat, adhkar
        for (let m = 0; m < 16; m++) {
          const flags = { nightPrayer: Boolean(m & 8), nawafil: Boolean(m & 4), taqibat: Boolean(m & 2), adhkar: Boolean(m & 1) };
          const combo = WorshipSchedule.filterWorshipSchedule(worshipCache.coreStations, worshipCache.groupedMafatih, worshipCache.anytimeDeeds, { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, ...flags });
          const comboCoreIds = new Set(combo.coreStations.map(s => s.id));
          for (const stId of combo.groupedMafatih.keys()) {
            assert(comboCoreIds.has(stId), `Fix 7 (${tc.label}): orphaned groupedMafatih key '${stId}' for filters ${JSON.stringify(flags)}`);
          }
        }
      }
    }
  );

  // 5. High-latitude recommended rule uses TwilightAngle above 48° (preserving finite Fajr, ishaToMid >= 30m, smooth transitions <= 5m)
  {
    assert(AstroEngine.HighLatitudeRule.recommended({ latitude: 51.5074 }) === AstroEngine.HighLatitudeRule.TwilightAngle && AstroEngine.HighLatitudeRule.recommended(59.9139) === AstroEngine.HighLatitudeRule.TwilightAngle && AstroEngine.HighLatitudeRule.recommended({ latitude: 48.0 }) === AstroEngine.HighLatitudeRule.MiddleOfTheNight && AstroEngine.HighLatitudeRule.recommended(BAGHDAD_COORDS.lat) === AstroEngine.HighLatitudeRule.MiddleOfTheNight, "Fix 5: HighLatitudeRule.recommended must return TwilightAngle above 48° and MiddleOfTheNight at <= 48°");

    const solsticeCivil = { year: 2026, month: 6, day: 21 };
    for (const city of [ASTRO_CITIES.london, ASTRO_CITIES.berlin, ASTRO_CITIES.oslo, ASTRO_CITIES.stockholm]) {
      const s = daySchedule(city, solsticeCivil, { highLatitudeRule: "recommended" });
      const expectedMid = Math.trunc(s.pt.sunset.getTime() + (s.nextFajr.getTime() - s.pt.sunset.getTime()) / 2);
      const ishaToMidMin = (s.sunnah.middleOfTheNight.getTime() - s.pt.isha.getTime()) / 60000;
      assert(s.sunnah.middleOfTheNight.getTime() === expectedMid && ishaToMidMin >= 30, `Fix 5 (${city.name} 2026-06-21): TwilightAngle summer solstice must keep ishaToMid >= 30m (got ${ishaToMidMin.toFixed(1)}m)`);
    }

    const finiteFajrCases = [
      { city: ASTRO_CITIES.paris, civil: { year: 2026, month: 5, day: 15 } },
      { city: ASTRO_CITIES.london, civil: { year: 2026, month: 5, day: 15 } },
      { city: ASTRO_CITIES.berlin, civil: { year: 2026, month: 5, day: 15 } },
      { city: ASTRO_CITIES.oslo, civil: { year: 2026, month: 4, day: 10 } }
    ];
    for (const { city, civil } of finiteFajrCases) {
      const s = daySchedule(city, civil, { highLatitudeRule: "recommended" });
      const astroFajrMs = solveAltitudeMs(civil, city, -16, true);
      const dateStr = `${civil.year}-${String(civil.month).padStart(2, "0")}-${String(civil.day).padStart(2, "0")}`;
      assert(Number.isFinite(astroFajrMs) && Math.abs(s.pt.fajr.getTime() - astroFajrMs) <= 1000, `Fix 5 (${city.name} ${dateStr}): finite astronomical 16-deg Fajr must be preserved (expected ${new Date(astroFajrMs).toISOString()}, got ${s.pt.fajr.toISOString()})`);
    }

    for (const city of [ASTRO_CITIES.paris, ASTRO_CITIES.london, ASTRO_CITIES.berlin]) {
      let prevFajrTod = null;
      let prevIshaTod = null;
      let maxJump = 0;
      for (let d = 0; d < 365; d++) {
        const dt = new Date(Date.UTC(2026, 0, 1 + d));
        const civil = { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
        const base = Date.UTC(civil.year, civil.month - 1, civil.day);
        const s = daySchedule(city, civil, { highLatitudeRule: "recommended" });
        const fajrTod = (s.pt.fajr.getTime() - base) / 60000;
        const ishaTod = (s.pt.isha.getTime() - base) / 60000;
        if (prevFajrTod !== null) {
          maxJump = Math.max(maxJump, Math.abs(fajrTod - prevFajrTod), Math.abs(ishaTod - prevIshaTod));
        }
        prevFajrTod = fajrTod;
        prevIshaTod = ishaTod;
      }
      assert(maxJump <= 5, `Fix 5 (${city.name}): day-over-day TwilightAngle Fajr/Isha transition must stay <= 5m (got ${maxJump.toFixed(2)}m)`);
    }
  }

  // 8. Ramadan next-day & pre-Fajr Sahar alerts align with lastThirdOfTheNight (Najaf 1447) + month boundaries
  {
    const alertPrefs = { enabled: true, extraStations: true, preAlertMinutes: 0 };
    const najafTimes = civil => PrayerTiming.computePrayerTimes(NAJAF_COORDS, civil, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
    withCatalogEnv(
      catalogDs,
      {
        ...NAJAF_ENV,
        stateOverrides: { alertPrefs, hijriOffset: 0 },
        stateKeys: ["hijri", "hijriOffset"]
      },
      () => {
        const getSliceAndPayloadFor = (isoStr, hijri, hijriOffset = 0) => {
          const now = new Date(isoStr);
          const slice = buildSlice(now, { hijri, hijriOffset, invalidate: true });
          return { slice, payload: buildSwSchedulePayload(now, slice.stations || slice.core) };
        };
        const findSaharDeed = (payload, dayPrefix) => payload.stations.find(s => s.tag.startsWith(`${dayPrefix}-deed-141-`) && s.isDeedAlert === true);
        const najafLastThirdMs = civil => najafTimes(civil).sunnah.lastThirdOfTheNight.getTime();

        // Fix 8: Non-standalone Sahar drawer deed_141 and coarse sahar group alert must NOT be emitted in SW alert payloads,
        // while the UI sahar station still aligns with Ramadan lastThirdOfTheNight / Shawwal nextFajr - 45m.
        const ramadanSaharScenarios = [
          {
            iso: "2026-02-28T00:30:00+03:00", hijri: { year: 1447, month: 9, day: 11 },
            noCoarseSahar: true,
            absent: [{ dayPrefix: "2026-02-28", msg: "Fix 8: non-standalone Sahar drawer deed_141 must not be emitted in SW alert payload" }]
          },
          {
            iso: "2026-03-18T12:00:00+03:00", hijri: { year: 1447, month: 9, day: 29 },
            absent: [{ dayPrefix: "2026-03-19", msg: "Fix 8: 30 Ramadan -> 1 Shawwal (2026-03-19) must not emit Ramadan-only Sahar deed_141" }]
          }
        ];

        for (const sc of ramadanSaharScenarios) {
          const { payload } = getSliceAndPayloadFor(sc.iso, sc.hijri, sc.hijriOffset ?? 0);
          if (sc.noCoarseSahar) {
            assert(!payload.stations.some(s => s.id === "sahar"), "Fix 8: coarse sahar group alert must not be emitted in SW alert payload");
          }
          for (const chk of sc.absent || []) assert(!findSaharDeed(payload, chk.dayPrefix), chk.msg);
        }

        // Fix 8b: Daytime (12:00+03:00) UI stations on Ramadan boundaries match after-Maghrib Sahar within 1s
        const dayVsEveParityCases = [
          {
            dayIso: "2026-02-17T12:00:00+03:00", eveIso: "2026-02-17T19:00:00+03:00",
            hijri: { year: 1447, month: 8, day: 29 },
            extractMs: res => (res.slice.stations || []).find(s => s.id === "sahar")?.time?.getTime(),
            expectedMs: najafLastThirdMs({ year: 2026, month: 2, day: 17 }),
            msg: "Fix 8b: Daytime 29 Sha'ban UI Sahar must match after-Maghrib Ramadan Sahar"
          },
          {
            dayIso: "2026-03-19T12:00:00+03:00", eveIso: "2026-03-19T19:00:00+03:00",
            hijri: { year: 1447, month: 9, day: 30 },
            extractMs: res => (res.slice.stations || []).find(s => s.id === "sahar")?.time?.getTime(),
            expectedMs: najafTimes({ year: 2026, month: 3, day: 19 }).nextFajr.getTime() - 45 * 60000,
            msg: "Fix 8b: Daytime 30 Ramadan UI Sahar must match after-Maghrib Shawwal Sahar"
          }
        ];
        for (const pc of dayVsEveParityCases) {
          const dayMs = pc.extractMs(getSliceAndPayloadFor(pc.dayIso, pc.hijri, 0));
          const eveMs = pc.extractMs(getSliceAndPayloadFor(pc.eveIso, pc.hijri, 0));
          const expectedOk = pc.expectedMs === undefined || Math.abs(dayMs - pc.expectedMs) <= 1000;
          assert(Number.isFinite(dayMs) && Number.isFinite(eveMs) && Math.abs(dayMs - eveMs) <= 1000 && expectedOk, `${pc.msg} (day=${dayMs}, eve=${eveMs})`);
        }
      }
    );
  }

  // 9. Lazy-load alert-sync.js in times.js coreHooks + empty-station short-circuit
  {
    const swMessages = [];
    const { doc } = createMockDocument({ page: "times", elements: ["snack", "snackMsg", "a11yStatus"] });
    const ls = createMockStorage();
    await withCatalogEnv(
      catalogDs,
      {
        globalKeys: ["document", "window", "localStorage", "Notification", "navigator", "setTimeout", "clearTimeout"],
        stateOverrides: {
          alertPrefs: { enabled: true, fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true, preAlertMinutes: 0 },
          hijri: { year: 1447, month: 9, day: 11 },
          hijriOffset: 0
        }
      },
      async ({ setGlobal }) => {
        await import("../../assets/js/pages/times.js");
        const swReg = { active: { postMessage(msg) { swMessages.push(msg); } } };
        setGlobal("document", doc);
        setGlobal("localStorage", ls);
        installMockNotification({ permission: "granted", href: "https://amli.local/" });
        setGlobal("navigator", { serviceWorker: createMockServiceWorker({ reg: swReg }) });
        await withMockEnv(
          {
            lazyHooks: {
              checkStationNotifications: undefined,
              scheduleNextStationAlert: undefined,
              syncScheduleToServiceWorker: undefined
            },
            clearAlertSchedule: true
          },
          async () => {
          const emptyRes = coreHooks.scheduleNextStationAlert(new Date(), []);
          assert(emptyRes === null, `Fix 9: empty-station scheduleNextStationAlert must return null synchronously without loading (got ${typeof emptyRes})`);
          assert(lazyHooks.scheduleNextStationAlert === undefined, "Fix 9: empty-station call must not load alert-sync.js");

          const syncPromise = triggerBackgroundAlertSync({ now: new Date("2026-02-28T09:00:00Z"), force: true });
          const payload = await syncPromise;
          assert(payload && Array.isArray(payload.stations) && payload.stations.length > 0 && swMessages.some(m => m && m.type === "SYNC_PRAYER_SCHEDULE"), "Fix 9: triggerBackgroundAlertSync must lazy-load alert-sync.js through times.js coreHooks wrapper and post SYNC_PRAYER_SCHEDULE");
          }
        );
      }
    );
  }

  // 10. setHijriOffset forces SW sync on non-times pages & preSig keys on state.hijriOffset
  {
    const { syncScheduleToServiceWorker } = await import("../../assets/js/alert-sync.js");
    const RIYADH_COORDS = { lat: 24.7136, lng: 46.6753 };
    const RIYADH_TZ = "Asia/Riyadh";
    const swMessages = [];
    const { doc } = createMockDocument({ page: "settings", elements: ["hijriDateLabel", "hijriOffsetBadge", "snack", "snackMsg", "a11yStatus"] });
    const ls = createMockStorage();
    await withCatalogEnv(
      catalogDs,
      {
        globalKeys: ["document", "window", "localStorage", "Notification", "navigator"],
        coords: RIYADH_COORDS,
        location: { lat: RIYADH_COORDS.lat, lng: RIYADH_COORDS.lng, cityAr: "الرياض", countryAr: "السعودية", tz: RIYADH_TZ, source: "manual" },
        cityTimeZone: RIYADH_TZ,
        stateOverrides: {
          activeTab: "settings",
          alertPrefs: { enabled: true, extraStations: true, fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true, preAlertMinutes: 0 },
          hijri: { year: 1447, month: 8, day: 28 },
          hijriOffset: -1
        },
        cleanup() {
          try { dismissToast(); } catch {}
        }
      },
      async ({ setGlobal }) => {
        const swReg = { active: { postMessage(msg) { swMessages.push(msg); } } };
        setGlobal("document", doc);
        setGlobal("localStorage", ls);
        installMockNotification({ permission: "granted", href: "https://amli.local/settings.html" });
        setGlobal("navigator", { serviceWorker: createMockServiceWorker({ reg: swReg }) });
        await withMockEnv(
          {
            coreHooks: { renderWorshipTimes: undefined }
          },
          async () => {
          setHijriOffset(0);
          await new Promise(r => setTimeout(r, 15));
          assert(swMessages.some(m => m && m.type === "SYNC_PRAYER_SCHEDULE"), "Fix 10: setHijriOffset must trigger forced SYNC_PRAYER_SCHEDULE even when renderWorshipTimes is unset");

          // Unforced syncScheduleToServiceWorker must rebuild nextDayAlerts when state.hijriOffset changes
          const ref = new Date("2026-02-16T12:00:00+03:00");
          state.hijriOffset = -1;
          state.hijri = { year: 1447, month: 8, day: 27 };
          invalidateWorshipCache();
          const st1 = buildWorshipStations(ref);
          const p1 = syncScheduleToServiceWorker(ref, st1, true);
          const occBefore = p1.stations.find(s => s.id === "hijri_occ_9_1" && s.tag.startsWith("2026-02-17-"));

          state.hijriOffset = 0;
          state.hijri = { year: 1447, month: 8, day: 28 };
          const p2 = syncScheduleToServiceWorker(ref, st1, false);
          const occAfter = p2.stations.find(s => s.id === "hijri_occ_9_1" && s.tag.startsWith("2026-02-17-"));
          assert(!occBefore && Boolean(occAfter), `Fix 10: unforced syncScheduleToServiceWorker must invalidate preSig on hijriOffset change and rebuild 2026-02-17 Ramadan eve occasion hijri_occ_9_1 (before=${occBefore?.timeMs}, after=${occAfter?.timeMs})`);
          }
        );
      }
    );
  }

  // 11. Active reader dateKey refreshes on foreground rollover, setHijriOffset, cross-tab HIJRI_OFFSET_KEY, live #readerCompleteBtn.onclick, and mid-fetch openItemReader rollover
  {
    const { openItemReader, refreshActiveReaderOnVisible } = await import("../../assets/js/pages/aml.js");
    const ls = createMockStorage();
    const { doc, byId } = createMockDocument({
      page: "aml",
      elements: [
        ["readerView", "section", { hidden: false }],
        ["readerTitle", "h1"],
        ["readerBody", "div"],
        ["readerGuideBtn", "button"],
        ["readerGuideTitle", "h2"],
        ["readerGuideBody", "div"],
        ["readerSaveBtn", "button"],
        ["readerAutoScrollBtn", "button"],
        ["readerScrollTopBtn", "button"],
        ["hijriDateLabel", "span"],
        ["hijriOffsetBadge", "span"],
        ["snack", "div"],
        ["snackMsg", "span"],
        ["a11yStatus", "div"]
      ]
    });
    const readerBody = byId.get("readerBody");
    const completeBtn = doc.createElement("button");
    completeBtn.id = "readerCompleteBtn";
    completeBtn.setAttribute("id", "readerCompleteBtn");
    const origBodyQs = readerBody.querySelector.bind(readerBody);
    readerBody.querySelector = sel => {
      if (sel === "#readerCompleteBtn" && String(readerBody.innerHTML || "").includes('id="readerCompleteBtn"')) {
        return completeBtn;
      }
      return origBodyQs(sel);
    };
    const origDocQs = doc.querySelector.bind(doc);
    doc.querySelector = sel => {
      if (sel === "#readerCompleteBtn" && String(readerBody.innerHTML || "").includes('id="readerCompleteBtn"')) {
        return completeBtn;
      }
      return origDocQs(sel);
    };
    const sampleItem = {
      id: 9901,
      title: "دعاء تجريبي",
      main: "أدعية يومية",
      arabic_text: "اللهم صل على محمد وآل محمد",
      guide: { steps: ["اقرأ الدعاء"] }
    };

    await withWorshipEnv(
      {
        frames: true,
        timers: true,
        globals: {
          document: doc,
          localStorage: ls,
          window: { location: { search: "?id=9901&from=times", pathname: "/aml.html", href: "https://amli.local/aml.html?id=9901&from=times" } },
          location: { search: "?id=9901&from=times", pathname: "/aml.html", href: "https://amli.local/aml.html?id=9901&from=times" }
        },
        calcSettings: { ...DEFAULT_CALC_SETTINGS },
        stateOverrides: {
          activeTab: "aml",
          hijriOffset: 0,
          hijri: { year: 1447, month: 10, day: 1 },
          viewHijri: { year: 1447, month: 10, day: 1 },
          selectedDay: { year: 1447, month: 10, day: 1 },
          progressStore: {},
          activeReader: null
        },
        lazyHooks: {
          refreshActiveReaderOnVisible
        },
        coreHooks: {
          renderWorshipTimes: () => {},
          isItemInAnyCollection: () => false,
          getItemReadingTextLength: () => 0,
          recordReadingProgress: () => {},
          getSavedReadingProgress: () => null,
          normalizeReaderAutoScrollSpeed: v => v || 1,
          isWakeLockSupported: () => false,
          getAccordionItems: () => [],
          buildAccordionHtml: () => "",
          buildModalProgressBarHtml: () => "",
          renderProvenanceHtml: () => ""
        },
        cleanup() {
          state.activeReader = null;
          try { dismissToast(); } catch {}
        }
      },
      async ({ frames }) => {
        const expectedCivil0 = getCivilWorshipDayKey();
        await openItemReader(sampleItem, { dateObj: state.hijri });
        assert(state.activeReader?.dateKey === expectedCivil0, `Fix 11: ?from=times without ?dayKey= must resolve civil dayKey ${expectedCivil0} (got ${state.activeReader?.dateKey})`);
        assert(typeof completeBtn.onclick === "function", "Fix 11: #readerCompleteBtn.onclick must be bound when opened with from=times");

        // 11a. Foreground syncHijriRollover refreshes active reader dateKey when opened without from=times
        await withPatched(globalThis.window.location, { search: "?id=9901" }, () =>
          withPatched(globalThis.location, { search: "?id=9901" }, async () => {
            await openItemReader(sampleItem, { dateObj: state.hijri });
            assert(state.activeReader?.dateKey === "1447-10-01", `Fix 11a: non-times reader initial dateKey must be 1447-10-01 (got ${state.activeReader?.dateKey})`);
            const rolled = syncHijriRollover(new Date("2026-03-22T12:00:00+03:00"));
            const rolledKey = getHijriDateKey(state.hijri);
            assert(rolled === true && state.activeReader?.dateKey === rolledKey, `Fix 11a: foreground syncHijriRollover must refresh state.activeReader.dateKey to ${rolledKey} (got ${state.activeReader?.dateKey})`);
          })
        );
        await openItemReader(sampleItem, { dateObj: state.hijri });

        // 11b. In-page setHijriOffset refreshes active reader civil dateKey on ?from=times
        setHijriOffset(1);
        const offsetCivilKey = getCivilWorshipDayKey();
        assert(state.activeReader?.dateKey === offsetCivilKey, `Fix 11b: setHijriOffset(1) must refresh state.activeReader.dateKey to ${offsetCivilKey} (got ${state.activeReader?.dateKey})`);

        // 11c. Cross-tab HIJRI_OFFSET_KEY storage event refreshes active reader civil dateKey on ?from=times
        ls.setItem(HIJRI_OFFSET_KEY, "-1");
        handleCrossTabStorageEvent({ key: HIJRI_OFFSET_KEY, storageArea: ls });
        frames.flush();
        const crossTabCivilKey = getCivilWorshipDayKey();
        assert(state.activeReader?.dateKey === crossTabCivilKey, `Fix 11c: cross-tab HIJRI_OFFSET_KEY sync must refresh state.activeReader.dateKey to ${crossTabCivilKey} (got ${state.activeReader?.dateKey})`);

        // 11d. Explicit ?dayKey= takes precedence over state.hijri across click, visibility refresh, async detail hydration, and retry
        state.hijri = { year: 1448, month: 1, day: 6 };
        await openItemReader(sampleItem, { dateObj: state.hijri, dayKey: "1448-01-05" });
        assert(state.activeReader?.dateKey === "1448-01-05" && state.activeReader?.explicitDayKey === "1448-01-05", `Fix 11d: explicit dayKey must win over state.hijri (got ${state.activeReader?.dateKey})`);
        refreshActiveReaderOnVisible({ dateObj: state.hijri });
        assert(state.activeReader?.dateKey === "1448-01-05", `Fix 11d: refreshActiveReaderOnVisible must preserve explicit dayKey 1448-01-05 (got ${state.activeReader?.dateKey})`);
        completeBtn.onclick();
        assert(state.activeReader?.dateKey === "1448-01-05", `Fix 11d: #readerCompleteBtn.onclick must preserve explicit dayKey 1448-01-05 (got ${state.activeReader?.dateKey})`);
        assert(getItemProgress("1448-01-05", "m-9901").done === true, "Fix 11d: #readerCompleteBtn.onclick must write done=true to explicit dayKey 1448-01-05");
        assert(getItemProgress("1448-01-06", "m-9901").done === false, "Fix 11d: #readerCompleteBtn.onclick must NOT write completion to sunset-rolled state.hijri 1448-01-06");

        // 11e. Async detail hydration preserves explicit dayKey even if state.hijri changes mid-fetch, and retry preserves dayKey
        const asyncItem = { id: 9902, title: "دعاء غير متزامن", main: "أدعية يومية" };
        state.hijri = { year: 1448, month: 1, day: 5 };
        let resolveDetail;
        const pendingDetail = new Promise(res => { resolveDetail = res; });
        await withPatched(coreHooks, { fetchItemDetail: () => pendingDetail }, async () => {
          const openPromise = openItemReader(asyncItem, { dateObj: state.hijri, dayKey: "1448-01-05" });
          state.hijri = { year: 1448, month: 1, day: 6 };
          resolveDetail({ id: 9902, arabic_text: "نص الدعاء", guide: { steps: ["خطوة"] } });
          await openPromise;
          assert(state.activeReader?.dateKey === "1448-01-05" && state.activeReader?.explicitDayKey === "1448-01-05", `Fix 11e: async hydration must preserve explicit dayKey 1448-01-05 (got ${state.activeReader?.dateKey})`);
        });

        // 11f. Retry handler preserves explicit dayKey on fetch failure
        const retryItem = { id: 9903, title: "دعاء إعادة المحاولة", main: "أدعية يومية" };
        let retryBtnEl = null;
        const prevQs = doc.querySelector;
        let fetchAttempts = 0;
        await withPatched(doc, {
          querySelector: sel => {
            if (sel === "#readerRetryBtn" && String(readerBody.innerHTML || "").includes('id="readerRetryBtn"')) {
              if (!retryBtnEl) retryBtnEl = { onclick: null };
              return retryBtnEl;
            }
            return prevQs(sel);
          }
        }, () => withPatched(coreHooks, {
          fetchItemDetail: async () => {
            fetchAttempts++;
            if (fetchAttempts === 1) throw new Error("Network error");
            return { id: 9903, arabic_text: "نص بعد الإعادة", guide: { steps: ["خطوة"] } };
          }
        }, async () => {
          state.hijri = { year: 1448, month: 1, day: 6 };
          await openItemReader(retryItem, { dateObj: state.hijri, dayKey: "1448-01-05" });
          assert(typeof retryBtnEl?.onclick === "function", "Fix 11f: retryBtn.onclick must be bound on fetch failure");
          await retryBtnEl.onclick();
          assert(state.activeReader?.dateKey === "1448-01-05" && state.activeReader?.explicitDayKey === "1448-01-05", `Fix 11f: retry must preserve explicit dayKey 1448-01-05 (got ${state.activeReader?.dateKey})`);
        }));

        // 11f2. Round 82: Live times URL omits civil dayKey; nocturnal/calendar pins preserve dayKey; midnight rollover updates activeReader.dateKey; aml visibilitychange runs syncHijriRollover
        {
          const RealDate = globalThis.Date;
          let fakeNowMs = new RealDate("2026-06-21T20:50:00Z").getTime(); // 23:50 Asia/Baghdad
          class RolloverDate extends RealDate {
            constructor(...args) { super(...(args.length ? args : [fakeNowMs])); }
            static now() { return fakeNowMs; }
          }
          await withPatched(globalThis, { Date: RolloverDate }, async () => {
            state.hijriOffset = 0;
            applyCityState(CITY_PRESETS.baghdad, { source: "catalog" });
            const liveCivil = getCivilWorshipDayKey();
            const nocturnalKey = getHijriDateKey(addHijriDays(resolveCivilHijriDate(), 1));
            assert(Boolean(liveCivil) && Boolean(nocturnalKey) && liveCivil !== nocturnalKey, `Fix 11f2: pre-midnight civil (${liveCivil}) must differ from nocturnal (${nocturnalKey})`);

            let assignedUrl = "";
            const { doc: timesDoc } = createMockDocument({ page: "times" });
            await withPatched(globalThis, {
              document: timesDoc,
              window: { location: { assign(u) { assignedUrl = u; }, href: "" } }
            }, async () => {
              await coreOpenItemReader({ id: 51 }, { from: "times", dayKey: liveCivil });
              assert(assignedUrl === "/aml?id=51&from=times", `Fix 11f2: live times civil dayKey must be omitted from /aml URL (got ${assignedUrl})`);
              assignedUrl = "";
              await coreOpenItemReader({ id: 51 }, { from: "times", dayKey: nocturnalKey });
              assert(assignedUrl === `/aml?id=51&from=times&dayKey=${encodeURIComponent(nocturnalKey)}`, `Fix 11f2: nocturnal times dayKey must be preserved (got ${assignedUrl})`);
              assignedUrl = "";
              await coreOpenItemReader({ id: 51 }, { from: "calendar", dayKey: liveCivil });
              assert(assignedUrl === `/aml?id=51&from=calendar&dayKey=${encodeURIComponent(liveCivil)}`, `Fix 11f2: calendar dayKey must always be preserved (got ${assignedUrl})`);
            });

            // Open reader from times without dayKey at 23:50, then cross midnight to 00:05
            await openItemReader(sampleItem, { dateObj: state.hijri });
            assert(state.activeReader?.dateKey === liveCivil && state.activeReader?.explicitDayKey === "", `Fix 11f2: live times reader must start on civil dayKey ${liveCivil} without explicitDayKey`);
            fakeNowMs = new RealDate("2026-06-21T21:05:00Z").getTime(); // 00:05 Asia/Baghdad next day
            const afterMidnightCivil = getCivilWorshipDayKey();
            assert(afterMidnightCivil !== liveCivil, `Fix 11f2: civil dayKey must advance across midnight (${liveCivil} -> ${afterMidnightCivil})`);
            refreshActiveReaderOnVisible({ dateObj: state.hijri });
            assert(state.activeReader?.dateKey === afterMidnightCivil, `Fix 11f2: refreshActiveReaderOnVisible must roll over activeReader.dateKey to ${afterMidnightCivil} (got ${state.activeReader?.dateKey})`);

            // Explicit nocturnal pin stays pinned across midnight
            fakeNowMs = new RealDate("2026-06-21T20:50:00Z").getTime();
            await openItemReader(sampleItem, { dateObj: state.hijri, dayKey: nocturnalKey });
            fakeNowMs = new RealDate("2026-06-21T21:05:00Z").getTime();
            refreshActiveReaderOnVisible({ dateObj: state.hijri });
            assert(state.activeReader?.dateKey === nocturnalKey, `Fix 11f2: explicit nocturnal dayKey ${nocturnalKey} must stay pinned across midnight (got ${state.activeReader?.dateKey})`);

            // Verify aml.html visibilitychange/pageshow run syncHijriRollover without page !== "aml" guard
            const coreSrc = readText("assets/js/core-app.js");
            assert(!coreSrc.includes('if (page !== "aml") { syncHijriRollover();'), "Fix 11f2: core-app.js must run syncHijriRollover() on aml visibilitychange/pageshow without page !== 'aml' guard");
            assert(coreSrc.includes('if (page !== "aml") scheduleNextSunsetRollover();'), "Fix 11f2: core-app.js must keep scheduleNextSunsetRollover() guarded by page !== 'aml'");
          });
        }
      }
    );

    // 11g. Active schedule completion day keys & syncProgressViews (carried evening 00:30 before legal midnight + daytime nocturnal 14:00)
    withCatalogEnv(
      catalogDs,
      {
        coords: { lat: CITY_PRESETS.madrid.lat, lng: CITY_PRESETS.madrid.lng },
        tz: CITY_PRESETS.madrid.tz
      },
      () => {
        let refreshCalls = 0;
        withPatched(coreHooks, { refreshWorshipProgressUI: () => { refreshCalls++; } }, () => {
          // 00:30 Madrid in June (before ~01:19 legal midnight): carried-over isha has completionDayKey = civilDayKey - 1
          const carriedProbe = new Date("2026-06-20T22:30:00Z"); // 00:30+02:00 on 2026-06-21
          invalidateWorshipCache();
          assert(worshipCache.activeCompletionDayKeys === null, "Fix 11g: invalidateWorshipCache must reset activeCompletionDayKeys");
          buildWorshipStations(carriedProbe);
          const ishaSt = (worshipCache.coreStations || []).find(s => s.id === "isha");
          const civilCarried = getCivilWorshipDayKey(carriedProbe);
          assert(Boolean(ishaSt && ishaSt.completionDayKey) && ishaSt.completionDayKey !== civilCarried, `Fix 11g: carried isha must have prior completionDayKey (${ishaSt?.completionDayKey} vs civil ${civilCarried})`);
          assert(isActiveScheduleCompletionDayKey(ishaSt.completionDayKey) === true, "Fix 11g: isActiveScheduleCompletionDayKey must return true for carried evening station");
          refreshCalls = 0;
          syncProgressViews(ishaSt.completionDayKey);
          assert(refreshCalls === 1, `Fix 11g: syncProgressViews(isha.completionDayKey) must call refreshWorshipProgressUI once, got ${refreshCalls}`);

          // 14:00 Madrid before sunset: upcoming nocturnal layl has completionDayKey = nightDayKey (civilDayKey + 1)
          const daytimeProbe = new Date("2026-06-21T12:00:00Z"); // 14:00+02:00
          invalidateWorshipCache();
          buildWorshipStations(daytimeProbe);
          const laylSt = (worshipCache.coreStations || []).find(s => s.id === "layl");
          const civilDaytime = getCivilWorshipDayKey(daytimeProbe);
          assert(Boolean(laylSt && laylSt.completionDayKey) && laylSt.completionDayKey !== civilDaytime, `Fix 11g: daytime layl must have upcoming nightDayKey (${laylSt?.completionDayKey} vs civil ${civilDaytime})`);
          assert(isActiveScheduleCompletionDayKey(laylSt.completionDayKey) === true, "Fix 11g: isActiveScheduleCompletionDayKey must return true for daytime nocturnal station");
          refreshCalls = 0;
          syncProgressViews(laylSt.completionDayKey);
          assert(refreshCalls === 1, `Fix 11g: syncProgressViews(layl.completionDayKey) must call refreshWorshipProgressUI once, got ${refreshCalls}`);

          // Historical day key outside activeCompletionDayKeys must not refresh Times UI
          assert(isActiveScheduleCompletionDayKey("1440-01-01") === false, "Fix 11g: historical day key must return false");
          refreshCalls = 0;
          syncProgressViews("1440-01-01");
          assert(refreshCalls === 0, `Fix 11g: syncProgressViews on unrelated historical date must not call refreshWorshipProgressUI, got ${refreshCalls}`);
        });
      }
    );
  }

  // 12. nafila_dhuhr.endTime aligns with dhuhr.endTime (10-minute Asr reserve window before sunset)
  withCatalogEnv(
    catalogDs,
    {
      stateOverrides: {
        timerFilters: { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nawafil: true },
        hijri: { year: 1447, month: 12, day: 29 }
      }
    },
    () => {
      const baghJune15 = PrayerTiming.computePrayerTimes(
        BAGHDAD_COORDS,
        { year: 2026, month: 6, day: 15 },
        PrayerTiming.DEFAULT_TIMING_SETTINGS,
        { timeZone: BAGHDAD_TZ }
      );
      const sunsetMinus5 = new Date(baghJune15.pt.sunset.getTime() - 5 * 60000);
      invalidateWorshipCache();
      buildWorshipStations(sunsetMinus5);
      const core = worshipCache.coreStations || [];
      const nafilaDhuhr = core.find(s => s.id === "nafila_dhuhr");
      const dhuhr = core.find(s => s.id === "dhuhr");
      assert(Boolean(nafilaDhuhr && dhuhr) && nafilaDhuhr.endTime.getTime() === dhuhr.endTime.getTime() && baghJune15.pt.sunset.getTime() - nafilaDhuhr.endTime.getTime() === 10 * 60000, `Fix 12: nafila_dhuhr.endTime must equal dhuhr.endTime (10m before sunset), got nafila_dhuhr=${nafilaDhuhr?.endTime?.toISOString()} vs dhuhr=${dhuhr?.endTime?.toISOString()}`);
      const filtered = WorshipSchedule.filterWorshipSchedule(
        core,
        worshipCache.groupedMafatih,
        worshipCache.anytimeDeeds,
        state.timerFilters
      );
      const parts = WorshipSchedule.partitionStations(sunsetMinus5, filtered.coreStations);
      assert(parts.endedFixed.some(s => s.id === "nafila_dhuhr") && !parts.activeNow.some(s => s.id === "nafila_dhuhr") && parts.endedFixed.some(s => s.id === "dhuhr"), "Fix 12: at sunset minus 5m with nawafil enabled, partitionStations must place nafila_dhuhr and dhuhr in endedFixed (not activeNow)");
    }
  );

  // 13. Hero station filter passes worshipCache.groupedMafatih (Ramadan sahar visible, eve_deeds excluded, non-Ramadan empty sahar hidden)
  {
    const timesSrc = readText("assets/js/pages/times.js");
    const heroFnSrc = timesSrc.match(/function updateHeroClock\([\s\S]*?\n\}/)?.[0] || "";
    runSourceChecks(assert, { heroFnSrc }, [{
      file: "heroFnSrc",
      mustInclude: [
        ["WorshipSchedule.filterWorshipSchedule(stations, worshipCache.groupedMafatih || null, [], state.timerFilters)", "Fix 13: times.js updateHeroClock must pass worshipCache.groupedMafatih || null (not null or new Map()) to WorshipSchedule.filterWorshipSchedule"],
        ["s.isStandaloneTimed", "Fix 13b: times.js updateHeroClock must include filtered standalone timed deeds rather than rejecting !s.isCore || s.rawItem"]
      ],
      mustExclude: [
        ["filterWorshipSchedule(stations, null,", "Fix 13: times.js updateHeroClock must pass worshipCache.groupedMafatih || null (not null or new Map()) to WorshipSchedule.filterWorshipSchedule"],
        ["new Map()", "Fix 13: times.js updateHeroClock must pass worshipCache.groupedMafatih || null (not null or new Map()) to WorshipSchedule.filterWorshipSchedule"],
        ["!s.isCore || s.rawItem", "Fix 13b: times.js updateHeroClock must include filtered standalone timed deeds rather than rejecting !s.isCore || s.rawItem"]
      ]
    }]);

    withCatalogEnv(
      catalogDs,
      {
        ...NAJAF_ENV,
        stateOverrides: { hijriOffset: 0, timerFilters: { ...WorshipSchedule.DEFAULT_TIMER_FILTERS } },
        stateKeys: ["hijri"]
      },
      () => {
        // 19 Ramadan 1447 night in Najaf: sahar has deeds and must remain Hero-eligible; eve_deeds stays heroEligible === false
        const { core: ramCore } = buildSlice(new Date("2026-03-08T22:00:00+03:00"), { hijri: { year: 1447, month: 9, day: 19 }, invalidate: true });
        const heroRes1 = WorshipSchedule.filterWorshipSchedule(ramCore, worshipCache.groupedMafatih || null, [], state.timerFilters);
        const heroRes2 = WorshipSchedule.filterWorshipSchedule(ramCore, worshipCache.groupedMafatih || null, [], state.timerFilters);
        assert(heroRes1 === heroRes2, "Fix 13: repeated Hero filterWorshipSchedule calls with worshipCache.groupedMafatih || null must hit cache");
        const ramSahar = heroRes1.coreStations.find(s => s.id === "sahar");
        assert(Boolean(ramSahar) && ramSahar.heroEligible !== false, "Fix 13: Ramadan 19 night Hero filter with worshipCache.groupedMafatih must retain Hero-eligible sahar station");
        const ramEve = heroRes1.coreStations.find(s => s.id === "eve_deeds");
        assert(!ramEve || ramEve.heroEligible === false, "Fix 13: eve_deeds must remain excluded from Hero countdown (heroEligible === false)");

        // Non-Ramadan night (15 Shawwal 1447): empty sahar must remain hidden
        const { core: shwCore } = buildSlice(new Date("2026-04-03T22:00:00+03:00"), { hijri: { year: 1447, month: 10, day: 15 }, invalidate: true });
        const shwHero = WorshipSchedule.filterWorshipSchedule(shwCore, worshipCache.groupedMafatih || null, [], state.timerFilters);
        assert(!shwHero.coreStations.some(s => s.id === "sahar"), "Fix 13: non-Ramadan empty sahar must remain hidden from Hero station list");
      }
    );

    // 14. getTimerFilterSig serializes all 6 flags including fastObligatory and fastRecommended
    const sigFnMatch = timesSrc.match(/function getTimerFilterSig\s*\([^)]*\)\s*\{[\s\S]*?\n\}/);
    assert(Boolean(sigFnMatch), "Fix 14: times.js must define getTimerFilterSig");
    if (sigFnMatch) {
      const getTimerFilterSigFn = new Function(`${sigFnMatch[0]}; return getTimerFilterSig;`)();
      const defSig = getTimerFilterSigFn(WorshipSchedule.DEFAULT_TIMER_FILTERS);
      const nullSig = getTimerFilterSigFn(null);
      const emptySig = getTimerFilterSigFn({});
      const recOnSig = getTimerFilterSigFn({ ...WorshipSchedule.DEFAULT_TIMER_FILTERS, fastRecommended: true });
      const oblOffSig = getTimerFilterSigFn({ ...WorshipSchedule.DEFAULT_TIMER_FILTERS, fastObligatory: false });
      assert(defSig === "001110" && nullSig === defSig && emptySig === defSig, `Fix 14: getTimerFilterSig must normalize DEFAULT/null/{} to 6-bit '001110' (got def=${defSig}, null=${nullSig}, empty=${emptySig})`);
      assert(recOnSig !== defSig && recOnSig === "001111", `Fix 14: getTimerFilterSig must change when fastRecommended toggles (got ${recOnSig} vs ${defSig})`);
      assert(oblOffSig !== defSig && oblOffSig === "001100", `Fix 14: getTimerFilterSig must change when fastObligatory toggles (got ${oblOffSig} vs ${defSig})`);
    }
  }

  // 15. Home taqibat classifier uses deed role (purpose_specific, trigger_position, obligatory prayer_triggers) instead of main chapter substring
  {
    const { homeIndex } = resolveDatasets(datasets, ["homeIndex"]);
    const homeById = new Map(homeIndex.map(it => [it.id, it]));
    const expectedNonTaqibatIds = [9, 431, 432, 542, 439, 440, 442, 443, 365, 503];
    const expectedTaqibatIds = [104, 150, 305, 413, 424, 427, 436, 437, 573];

    for (const [ids, expected, label] of [
      [expectedNonTaqibatIds, false, "non-taqibat (adhkar)"],
      [expectedTaqibatIds, true, "taqibat"]
    ]) {
      for (const id of ids) {
        const item = homeById.get(id);
        assert(Boolean(item), `Fix 15: data/mafatih_home_index.json must contain ID ${id}`);
        if (item) assert(WorshipSchedule.isTaqibatDeed(item) === expected, `Fix 15: ID ${id} (${item.title}) must classify as ${label}`);
      }
    }

    const wrapDeed = (id, extra = {}) => {
      const rawItem = homeById.get(id);
      return { id: `m-${id}`, name: rawItem.title, kind: rawItem.type, rawItem, ...extra };
    };
    const coreFixture = [
      ["subh", "prayer", "2026-07-21T02:00:00Z", "2026-07-21T03:30:00Z"],
      ["nafila_dhuhr", "deed", "2026-07-21T08:55:00Z", "2026-07-21T09:20:00Z"],
      ["dhuhr", "prayer", "2026-07-21T09:00:00Z", "2026-07-21T15:30:00Z"],
      ["asr", "prayer", "2026-07-21T12:30:00Z", "2026-07-21T15:30:00Z"],
      ["maghrib", "prayer", "2026-07-21T16:15:00Z", "2026-07-21T20:30:00Z"],
      ["isha", "prayer", "2026-07-21T17:15:00Z", "2026-07-21T20:30:00Z"],
      ["layl", "deed", "2026-07-21T21:00:00Z", "2026-07-22T02:00:00Z"]
    ].map(([id, category, s, e]) => ({ id, category, isCore: true, time: new Date(s), endTime: new Date(e) }));
    coreFixture.push(wrapDeed(9, { isStandaloneTimed: true, parentStationId: "standalone_timed" }));
    const groupedFixture = new Map([
      ["subh", [305, 413, 424, 427, 436, 437, 104].map(id => wrapDeed(id))],
      ["nafila_dhuhr", [wrapDeed(573)]], ["dhuhr", [wrapDeed(439)]], ["asr", [wrapDeed(440)]],
      ["maghrib", [150, 503, 442].map(id => wrapDeed(id))], ["isha", [wrapDeed(443)]], ["layl", [wrapDeed(365)]]
    ]);
    const anytimeFixture = [431, 432, 542].map(id => wrapDeed(id));

    const visibleIdsFor = overrides => {
      const res = WorshipSchedule.filterWorshipSchedule(coreFixture, groupedFixture, anytimeFixture, { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, ...overrides });
      const ids = new Set();
      for (const st of res.coreStations || []) if (st?.rawItem?.id != null) ids.add(st.rawItem.id);
      res.groupedMafatih?.forEach(list => { for (const d of list || []) if (d?.rawItem?.id != null) ids.add(d.rawItem.id); });
      for (const d of res.anytimeDeeds || []) if (d?.rawItem?.id != null) ids.add(d.rawItem.id);
      return ids;
    };

    const adhkarOnlyIds = visibleIdsFor({ nightPrayer: true, taqibat: false, adhkar: true });
    for (const id of expectedNonTaqibatIds) assert(adhkarOnlyIds.has(id), `Fix 15: under { taqibat: false, adhkar: true }, ID ${id} must remain visible`);
    for (const id of expectedTaqibatIds) assert(!adhkarOnlyIds.has(id), `Fix 15: under { taqibat: false, adhkar: true }, ID ${id} must be hidden`);

    const taqibatOnlyIds = visibleIdsFor({ nightPrayer: true, nawafil: true, taqibat: true, adhkar: false });
    for (const id of expectedTaqibatIds) assert(taqibatOnlyIds.has(id), `Fix 15: under { nawafil: true, taqibat: true, adhkar: false }, ID ${id} must remain visible`);
    for (const id of expectedNonTaqibatIds) assert(!taqibatOnlyIds.has(id), `Fix 15: under { nawafil: true, taqibat: true, adhkar: false }, ID ${id} must be hidden`);
    assert(!visibleIdsFor({ nawafil: false, taqibat: true, adhkar: true }).has(573), "Fix 15: ID 573 must be hidden when nawafil=false even if taqibat=true and adhkar=true");
    assert(!visibleIdsFor({ nawafil: true, taqibat: false, adhkar: true }).has(573), "Fix 15: ID 573 must be hidden when taqibat=false even if nawafil=true and adhkar=true");
    for (const beforeId of [408, 571, 572]) {
      const beforeItem = homeById.get(beforeId);
      assert(Boolean(beforeItem) && WorshipSchedule.isTaqibatDeed(beforeItem) === false, `Fix 15: ID ${beforeId} (type='أدعية', before) must remain non-taqibat`);
    }

    // Round 82: Station-aware prayer phase (#573 in nafila_dhuhr) & station/window-aware taqibat (#182, #552, #365)
    {
      const item573 = homeById.get(573);
      assert(WorshipSchedule.getDeedPrayerPhase(item573) === "before", `Fix 15 R82: raw getDeedPrayerPhase(#573) without station must remain "before"`);
      assert(WorshipSchedule.getDeedPrayerPhase(item573, "nafila_dhuhr") === "after", `Fix 15 R82: getDeedPrayerPhase(#573, "nafila_dhuhr") must return "after"`);
      assert(WorshipSchedule.getDeedPrayerPhase({ rawItem: item573, parentStationId: "nafila_dhuhr" }) === "after", `Fix 15 R82: getDeedPrayerPhase with parentStationId="nafila_dhuhr" must return "after"`);
      assert(WorshipSchedule.getDeedPrayerPhase(item573, "dhuhr") === "before", `Fix 15 R82: getDeedPrayerPhase(#573, "dhuhr") must remain "before"`);
      const mockMaghribBefore = { execution_window: { trigger_position: "before", prayer_triggers: ["maghrib"] } };
      assert(WorshipSchedule.getDeedPrayerPhase(mockMaghribBefore, "nafila_maghrib") === "before", `Fix 15 R82: nafila_maghrib must not remap "before" to "after"`);

      const item182 = homeById.get(182);
      const item552 = homeById.get(552);
      const item365 = homeById.get(365);
      assert(Boolean(item182) && Boolean(item552) && Boolean(item365), "Fix 15 R82: homeIndex must include #182, #552, and #365");
      assert(WorshipSchedule.isTaqibatDeed(item182, "subh") === true, "Fix 15 R82: #182 must classify as taqibat in subh");
      assert(WorshipSchedule.isTaqibatDeed(item182, "ghuroob") === false, "Fix 15 R82: #182 must classify as adhkar (non-taqibat) in ghuroob");
      assert(WorshipSchedule.isTaqibatDeed(item182) === true, "Fix 15 R82: #182 without station must classify as taqibat via windows[].prayer_trigger");
      assert(WorshipSchedule.isTaqibatDeed(item552, "maghrib") === true, "Fix 15 R82: #552 must classify as taqibat in maghrib");
      assert(WorshipSchedule.isTaqibatDeed(item552, "morning_deeds") === false, "Fix 15 R82: #552 must classify as adhkar (non-taqibat) in morning_deeds");
      assert(WorshipSchedule.isTaqibatDeed(item365, "layl") === false && WorshipSchedule.isTaqibatDeed(item365) === false, "Fix 15 R82: #365 must remain non-taqibat in layl and without station");

      const stationSplitCore = [
        ...coreFixture,
        { id: "morning_deeds", category: "deed", isCore: true, time: new Date("2026-07-21T02:30:00Z"), endTime: new Date("2026-07-21T04:00:00Z") },
        { id: "ghuroob", category: "deed", isCore: true, time: new Date("2026-07-21T15:30:00Z"), endTime: new Date("2026-07-21T16:15:00Z") }
      ];
      const stationSplitGrouped = new Map([
        ["subh", [wrapDeed(182)]],
        ["ghuroob", [wrapDeed(182)]],
        ["maghrib", [wrapDeed(552)]],
        ["morning_deeds", [wrapDeed(552)]],
        ["layl", [wrapDeed(365)]]
      ]);
      const taqOnlyRes = WorshipSchedule.filterWorshipSchedule(stationSplitCore, stationSplitGrouped, [], { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nightPrayer: true, taqibat: true, adhkar: false });
      assert(taqOnlyRes.groupedMafatih.get("subh")?.some(d => d.rawItem.id === 182) && !taqOnlyRes.groupedMafatih.has("ghuroob"), "Fix 15 R82: filterWorshipSchedule(taqibat=true,adhkar=false) must keep #182 in subh and hide it in ghuroob");
      assert(taqOnlyRes.groupedMafatih.get("maghrib")?.some(d => d.rawItem.id === 552) && !taqOnlyRes.groupedMafatih.has("morning_deeds"), "Fix 15 R82: filterWorshipSchedule(taqibat=true,adhkar=false) must keep #552 in maghrib and hide it in morning_deeds");
      assert(!taqOnlyRes.groupedMafatih.has("layl"), "Fix 15 R82: filterWorshipSchedule(taqibat=true,adhkar=false) must hide #365 in layl");
      const adhkarOnlyRes = WorshipSchedule.filterWorshipSchedule(stationSplitCore, stationSplitGrouped, [], { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nightPrayer: true, taqibat: false, adhkar: true });
      assert(!adhkarOnlyRes.groupedMafatih.has("subh") && adhkarOnlyRes.groupedMafatih.get("ghuroob")?.some(d => d.rawItem.id === 182), "Fix 15 R82: filterWorshipSchedule(taqibat=false,adhkar=true) must keep #182 in ghuroob and hide it in subh");
      assert(!adhkarOnlyRes.groupedMafatih.has("maghrib") && adhkarOnlyRes.groupedMafatih.get("morning_deeds")?.some(d => d.rawItem.id === 552), "Fix 15 R82: filterWorshipSchedule(taqibat=false,adhkar=true) must keep #552 in morning_deeds and hide it in maghrib");
      assert(adhkarOnlyRes.groupedMafatih.get("layl")?.some(d => d.rawItem.id === 365), "Fix 15 R82: filterWorshipSchedule(taqibat=false,adhkar=true) must keep #365 in layl");
    }
  }

  // 16. R81A: On-demand astro-engine loading for sunset-anchored Hijri dates (post-sunset boot, pre-sunset skeleton reveal, openItemReader dayKey)
  {
    const madridCoords = { lat: 40.4168, lng: -3.7038 };
    const madridLoc = { cityAr: "مدريد", countryAr: "إسبانيا", lat: 40.4168, lng: -3.7038, tz: "Europe/Madrid", source: "catalog" };
    const postSunset = new Date("2026-06-15T20:30:00Z"); // 22:30 Europe/Madrid (after 21:46 sunset)
    const preSunset = new Date("2026-06-15T12:00:00Z"); // 14:00 Europe/Madrid (before sunset)
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    await withMockEnv(
      {
        state: ["coords", "location", "locationStatus", "calcSettings", "hijriOffset", "hijri", "viewHijri", "selectedDay", "activeTab"],
        coreHooks: { getSunsetBoundaries: undefined, getNextSunsetBoundary: undefined },
        cleanup() {
          globalThis.document = prevDoc;
          globalThis.window = prevWin;
        }
      },
      async () => {
        const { doc, byId } = createMockDocument({ presets: ["calendar"], elements: ["hijriDateLabel", "hijriOffsetBtn"] });
        doc.body.dataset.page = "calendar";
        doc.readyState = "loading";
        globalThis.document = doc;
        bootPage({ pageId: "calendar", catalogNeeds: { index: false, schedule: false, buckets: false }, onRender() {} });
        state.activeTab = "calendar";
        state.coords = madridCoords;
        state.location = madridLoc;
        state.locationStatus = "ready";
        state.calcSettings = { ...DEFAULT_CALC_SETTINGS };
        state.hijriOffset = 0;

        const label = byId.get("hijriDateLabel");
        const setSkel = () => { label.textContent = ""; label.setAttribute("data-sk", ""); label.setAttribute("aria-hidden", "true"); };

        // 16a. Post-sunset boot keeps skeleton synchronously, then reconciles to post-sunset Hijri date once astro-engine loads
        setSkel();
        coreHooks.loadHijriDate(postSunset, { deferRollover: true });
        assert(label.hasAttribute("data-sk"), "Fix 16a: loadHijriDate must keep #hijriDateLabel in data-sk skeleton state while astro-engine loads");
        const loadedPost = await ensureSunsetEngineForHijri(postSunset);
        assert(loadedPost === true && typeof coreHooks.getSunsetBoundaries === "function", "Fix 16a: ensureSunsetEngineForHijri must load astro-engine and attach getSunsetBoundaries");
        const expectedPostKey = getHijriDateKey(computeAutoHijriDate(postSunset, 1, "Europe/Madrid"));
        assert(getHijriDateKey(state.hijri) === expectedPostKey, `Fix 16a: post-sunset Madrid Hijri date must reconcile to ${expectedPostKey}, got ${getHijriDateKey(state.hijri)}`);
        assert(!label.hasAttribute("data-sk") && Boolean(label.textContent), "Fix 16a: post-sunset reconciliation must clear data-sk and paint #hijriDateLabel");

        // 16b. Pre-sunset boot clears skeleton even though syncHijriRollover returns false
        coreHooks.getSunsetBoundaries = undefined;
        coreHooks.getNextSunsetBoundary = undefined;
        setSkel();
        coreHooks.loadHijriDate(preSunset, { deferRollover: true });
        assert(label.hasAttribute("data-sk"), "Fix 16b: pre-sunset loadHijriDate must keep data-sk synchronously while astro-engine loads");
        await ensureSunsetEngineForHijri(preSunset);
        const expectedPreKey = getHijriDateKey(computeAutoHijriDate(preSunset, 0, "Europe/Madrid"));
        assert(getHijriDateKey(state.hijri) === expectedPreKey, `Fix 16b: pre-sunset Madrid Hijri date must stay ${expectedPreKey}, got ${getHijriDateKey(state.hijri)}`);
        assert(!label.hasAttribute("data-sk") && Boolean(label.textContent), "Fix 16b: pre-sunset ensureSunsetEngineForHijri must still clear data-sk and paint #hijriDateLabel");

        // 16c. openItemReader awaits ensureSunsetEngineForHijri before building dayKey when o.dateObj === state.hijri
        coreHooks.getSunsetBoundaries = undefined;
        coreHooks.getNextSunsetBoundary = undefined;
        state.hijri = computeAutoHijriDate(postSunset, 0, "Europe/Madrid");
        const RealDate = globalThis.Date;
        class PostSunsetDate extends RealDate {
          constructor(...args) { super(...(args.length ? args : [postSunset.getTime()])); }
          static now() { return postSunset.getTime(); }
        }
        let assignedUrl = "";
        globalThis.window = { location: { assign(u) { assignedUrl = u; }, href: "" } };
        await withPatched(globalThis, { Date: PostSunsetDate }, async () => {
          await openItemReader({ id: 42 }, { dateObj: state.hijri });
        });
        assert(assignedUrl.includes(`dayKey=${encodeURIComponent(expectedPostKey)}`), `Fix 16c: openItemReader must await ensureSunsetEngineForHijri and use reconciled dayKey=${expectedPostKey} (got ${assignedUrl})`);
      }
    );
  }

  return validatorResult(
    "devotional-timing-accuracy",
    errors,
    "All 8 Devotional Timing Accuracy fixes verified (cross-tab alert reschedule, stale station invalidation, Imsakiyah offset/refresh, Ramadan Sahar last-third + next-day/pre-Fajr alerts, high-lat TwilightAngle >48°, default Asr/Isha triggers, item 461 eve_deeds isolation)"
  );
}

export async function validateTimingAccuracy(datasets) {
  const twRes = await validateTimingWindows(datasets);
  const dtaRes = await validateDevotionalTimingAccuracy(datasets);
  return validatorResult("timing-accuracy", [...twRes.errors, ...dtaRes.errors], `${twRes.summary}; ${dtaRes.summary}`);
}


// === Astronomical Engine & High-Latitude Timing Validator (merged from check-astro-engine.mjs) ===

const MS_MIN = 60000;

function isFiniteDate(d) {
  return d instanceof Date && Number.isFinite(d.getTime());
}

const coreStationsFromSchedule = (s, extra = {}) =>
  WorshipSchedule.buildCoreWorshipStations({
    dayPt: s.pt, eveningPt: s.pt, eveningSunnah: s.sunnah,
    nextFajr: s.nextFajr, prevSunset: s.prevSunset, ongoingSunnah: s.ongoingNight,
    ...extra
  });

const hasNocturnalOrder = s =>
  s.pt.sunset <= s.pt.maghrib && s.pt.maghrib <= s.pt.isha && s.pt.isha < s.sunnah.middleOfTheNight;

export function validateAstroEngine() {
  const { errors, assert } = createAssert();
  let checks = 0;
  const summerSolstice = { year: 2026, month: 6, day: 21 };
  const winterSolstice = { year: 2026, month: 12, day: 21 };
  const highLatCities = [ASTRO_CITIES.oslo, ASTRO_CITIES.reykjavik, ASTRO_CITIES.tromso, ASTRO_CITIES.ushuaia, ASTRO_CITIES.london];
  const highLatDates = [summerSolstice, winterSolstice];
  const rules = [AstroEngine.HighLatitudeRule.MiddleOfTheNight, AstroEngine.HighLatitudeRule.SeventhOfTheNight, AstroEngine.HighLatitudeRule.TwilightAngle];
  const methods = ["Jafari", "MuslimWorldLeague", "UmmAlQura", "Qatar"];
  const shortNightCities = [ASTRO_CITIES.reykjavik, ASTRO_CITIES.tromso];

  // 1. High-latitude solstices across Oslo, Reykjavik, Tromso, Ushuaia, London
  for (const city of highLatCities) {
    for (const civil of highLatDates) {
      for (const rule of rules) {
        for (const method of methods) {
          checks++;
          const schedule = daySchedule(city, civil, { method, highLatitudeRule: rule });
          const { pt, sunnah, nextFajr } = schedule;
          const label = `${city.name} ${civil.year}-${civil.month}-${civil.day} ${method}/${rule}`;
          const required = [pt.fajr, pt.sunrise, pt.dhuhr, pt.asr, pt.sunset, pt.maghrib, pt.isha, sunnah.start, sunnah.end, sunnah.middleOfTheNight, sunnah.lastThirdOfTheNight, nextFajr];
          if (!required.every(isFiniteDate)) { errors.push(`${label}: non-finite date in schedule`); continue; }
          assert(!(!(pt.fajr <= pt.sunrise && pt.sunrise < pt.dhuhr && pt.dhuhr < pt.asr && pt.asr < pt.sunset)), `${label}: daytime chronological order violated`);
          assert(hasNocturnalOrder(schedule), `${label}: nocturnal order violated (sunset=${pt.sunset.toISOString()}, maghrib=${pt.maghrib.toISOString()}, isha=${pt.isha.toISOString()}, mid=${sunnah.middleOfTheNight.toISOString()})`);
          const probeMs = Math.floor((pt.isha.getTime() + sunnah.middleOfTheNight.getTime()) / 2);
          const bucket = PrayerTiming.getPrayerPeriodBucket(new Date(probeMs), schedule, { showIshaOpt: true });
          if (bucket !== 7) errors.push(`${label}: expected bucket 7 between isha and middleOfTheNight, got ${bucket}`);
        }
      }
    }
  }

  // 2. Smooth day-to-day twilight transitions (no overnight +146.6m jump in London/Oslo/Reykjavik/Ushuaia)
  for (const w of [
    { ...ASTRO_CITIES.london, start: [2026, 5, 1], days: 90 },
    { ...ASTRO_CITIES.oslo, start: [2026, 4, 15], days: 90 },
    { ...ASTRO_CITIES.reykjavik, start: [2026, 4, 15], days: 90 },
    { ...ASTRO_CITIES.ushuaia, start: [2026, 11, 1], days: 75 }
  ]) {
    let prevFajrTod = null;
    let prevIshaTod = null;
    for (let i = 0; i < w.days; i++) {
      checks++;
      const d = new Date(Date.UTC(w.start[0], w.start[1] - 1, w.start[2] + i));
      const civil = { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
      const s = daySchedule(w, civil, { highLatitudeRule: "recommended" });
      const dayBase = Date.UTC(civil.year, civil.month - 1, civil.day);
      const fajrTod = (s.pt.fajr.getTime() - dayBase) / MS_MIN;
      const ishaTod = (s.pt.isha.getTime() - dayBase) / MS_MIN;
      assert(!(prevFajrTod !== null && Math.abs(fajrTod - prevFajrTod) > 40), `${w.name} ${civil.year}-${civil.month}-${civil.day}: Fajr jumped ${(fajrTod - prevFajrTod).toFixed(1)} min overnight`);
      assert(!(prevIshaTod !== null && Math.abs(ishaTod - prevIshaTod) > 40), `${w.name} ${civil.year}-${civil.month}-${civil.day}: Isha jumped ${(ishaTod - prevIshaTod).toFixed(1)} min overnight`);
      prevFajrTod = fajrTod;
      prevIshaTod = ishaTod;
    }
  }

  // 3. Date-line timezone civil date anchoring (UTC+13 / UTC+14 negative-longitude + standard Pacific controls)
  for (const loc of [
    { name: "Apia", lat: -13.8333, lng: -171.7518, tz: "Pacific/Apia" },
    { name: "Kiritimati", lat: 1.8721, lng: -157.4278, tz: "Pacific/Kiritimati" },
    { name: "Auckland", lat: -36.8485, lng: 174.7633, tz: "Pacific/Auckland" },
    { name: "Honolulu", lat: 21.3069, lng: -157.8583, tz: "Pacific/Honolulu" }
  ]) {
    for (const civil of [{ year: 2026, month: 1, day: 1 }, summerSolstice, winterSolstice]) {
      checks++;
      const expectedKey = TzDate.formatCivilDateKey(civil.year, civil.month, civil.day);
      const s = daySchedule(loc, civil);
      for (const field of ["sunrise", "dhuhr", "asr", "sunset"]) {
        const actualKey = TzDate.getCivilDateKey(s.pt[field], loc.tz);
        if (actualKey !== expectedKey) errors.push(`${loc.name} (${loc.tz}) ${expectedKey}: ${field} landed on ${actualKey} instead of ${expectedKey}`);
      }
    }
  }

  // 4. User minute adjustments & ishaInterval presets (UmmAlQura, Qatar)
  checks++;
  const expectedShifts = { fajr: -2, sunrise: 1, dhuhr: 3, asr: -1, maghrib: 2, isha: 4 };
  const meccaBase = daySchedule(ASTRO_CITIES.mecca, summerSolstice);
  const meccaAdj = daySchedule(ASTRO_CITIES.mecca, summerSolstice, { adjustments: expectedShifts });
  for (const [k, mins] of Object.entries(expectedShifts)) {
    const diff = (meccaAdj.pt[k].getTime() - meccaBase.pt[k].getTime()) / MS_MIN;
    if (diff !== mins) errors.push(`Mecca adjustment ${k}: expected ${mins} min shift, got ${diff}`);
  }
  for (const preset of ["UmmAlQura", "Qatar"]) {
    checks++;
    const s = daySchedule(ASTRO_CITIES.mecca, summerSolstice, { method: preset });
    const intervalMin = (s.pt.isha.getTime() - s.pt.maghrib.getTime()) / MS_MIN;
    if (intervalMin !== 90) errors.push(`${preset} ishaInterval: expected 90 min after maghrib, got ${intervalMin}`);
  }

  // 5. Ja'fari sunset-to-next-Fajr computeNightBoundaries & computeQibla
  checks++;
  const expectedMid = Math.trunc(meccaBase.pt.sunset.getTime() + (meccaBase.nextFajr.getTime() - meccaBase.pt.sunset.getTime()) / 2);
  const expectedLastThird = Math.trunc(meccaBase.nextFajr.getTime() - (meccaBase.nextFajr.getTime() - meccaBase.pt.sunset.getTime()) / 3);
  assert(!(meccaBase.sunnah.start.getTime() !== meccaBase.pt.sunset.getTime() || meccaBase.sunnah.end.getTime() !== meccaBase.nextFajr.getTime() || meccaBase.sunnah.middleOfTheNight.getTime() !== expectedMid || meccaBase.sunnah.lastThirdOfTheNight.getTime() !== expectedLastThird), "Ja'fari computeNightBoundaries (sunset-to-next-Fajr) contract violated");
  checks++;
  const qiblaLondon = AstroEngine.computeQibla(ASTRO_CITIES.london.lat, ASTRO_CITIES.london.lng);
  if (!(qiblaLondon > 118 && qiblaLondon < 120)) errors.push(`computeQibla(London) out of expected range: ${qiblaLondon}`);

  // 6. Mid-latitude 0.0-second Meeus precision parity (reference epochs)
  for (const ref of [
    { name: "Mecca 2026-06-21 Jafari", city: ASTRO_CITIES.mecca, civil: summerSolstice, method: "Jafari", expected: { fajr: 1782005059474, sunrise: 1782009557950, dhuhr: 1782033749974, asr: 1782045741478, sunset: 1782057941975, maghrib: 1782058998423, isha: 1782061824131 } },
    { name: "Najaf 2026-03-20 Jafari", city: { lat: 32.0, lng: 44.33, tz: BAGHDAD_TZ }, civil: { year: 2026, month: 3, day: 20 }, method: "Jafari", expected: { fajr: 1773971696710, sunrise: 1773976007386, dhuhr: 1773997810310, asr: 1774010250429, sunset: 1774019643162, maghrib: 1774020681858, isha: 1774023387283 } },
    { name: "Tehran 2026-12-21 Tehran", city: { lat: 35.6892, lng: 51.389, tz: "Asia/Tehran" }, civil: winterSolstice, method: "Tehran", expected: { fajr: 1797819007538, sunrise: 1797824412734, dhuhr: 1797841946323, asr: 1797851210520, sunset: 1797859479569, maghrib: 1797860698250, isha: 1797863736154 } }
  ]) {
    checks++;
    const s = daySchedule(ref.city, ref.civil, { method: ref.method });
    for (const [k, expectedMs] of Object.entries(ref.expected)) {
      const actualMs = s.pt[k].getTime();
      if (Math.abs(actualMs - expectedMs) > 0) errors.push(`${ref.name} ${k}: expected ${expectedMs}ms, got ${actualMs}ms (delta ${actualMs - expectedMs}ms)`);
    }
  }

  // 7 & 8. Summer Isha astronomical parity in mid-latitude cities & London 4.5-deg Maghrib parity
  const checkAltitudeParity = (label, city, civil, field, angle, isMorning, settings = { highLatitudeRule: "recommended" }) => {
    checks++;
    const s = daySchedule(city, civil, settings);
    const expectedMs = solveAltitudeMs(civil, city, angle, isMorning);
    const actualMs = s.pt[field].getTime();
    assert(!(!Number.isFinite(expectedMs) || Math.abs(actualMs - expectedMs) > 1000), `${label}: expected ${expectedMs}ms, got ${actualMs}ms (delta ${actualMs - expectedMs}ms)`);
  };
  for (const city of [
    { name: "Zurich", lat: 47.3769, lng: 8.5417, tz: "Europe/Zurich" },
    { name: "Seattle", lat: 47.6062, lng: -122.3321, tz: "America/Los_Angeles" },
    { name: "Toronto", lat: 43.6532, lng: -79.3832, tz: "America/Toronto" },
    { name: "Milan", lat: 45.4642, lng: 9.19, tz: "Europe/Rome" }
  ]) {
    checkAltitudeParity(`${city.name} 2026-06-21 Jafari Isha parity failed`, city, summerSolstice, "isha", -14, false);
  }
  checkAltitudeParity("London 2026-06-21 Jafari 4.5-deg Maghrib parity failed", ASTRO_CITIES.london, summerSolstice, "maghrib", -4.5, false);

  // 9. Svalbard monotonic chronological order under MoonsightingCommittee offsets
  for (const civil of highLatDates) {
    checks++;
    const { pt } = daySchedule(ASTRO_CITIES.svalbard, civil, { method: "MoonsightingCommittee", highLatitudeRule: "recommended" });
    assert(!(!(pt.fajr <= pt.sunrise && pt.sunrise <= pt.dhuhr && pt.dhuhr <= pt.asr && pt.asr <= pt.sunset && pt.sunset <= pt.maghrib && pt.maghrib <= pt.isha)), `Svalbard ${civil.year}-${civil.month}-${civil.day} MoonsightingCommittee monotonic order violated: dhuhr=${pt.dhuhr.toISOString()}, asr=${pt.asr.toISOString()}, sunset=${pt.sunset.toISOString()}`);
  }

  // 10. Active nafila_maghrib and ghufayla windows on short summer nights (Reykjavik & Tromso) + equal boundary
  const checkActiveMaghribNawafil = (label, s) => {
    const stations = coreStationsFromSchedule(s, { isAfterSunset: true });
    const nafilaMaghrib = stations.find(st => st.id === "nafila_maghrib");
    const ghufayla = stations.find(st => st.id === "ghufayla");
    if (!nafilaMaghrib || !ghufayla) { errors.push(`${label}: missing nafila_maghrib or ghufayla station`); return; }
    if (nafilaMaghrib.time.getTime() > nafilaMaghrib.endTime.getTime() || ghufayla.time.getTime() > ghufayla.endTime.getTime()) {
      errors.push(`${label}: inverted nafila_maghrib or ghufayla window`); return;
    }
    const probeMs = Math.floor((ghufayla.time.getTime() + ghufayla.endTime.getTime()) / 2);
    const activeIds = new Set(WorshipSchedule.partitionStations(new Date(probeMs), stations).activeNow.map(st => st.id));
    assert(!(!activeIds.has("nafila_maghrib") || !activeIds.has("ghufayla")), `${label}: expected nafila_maghrib and ghufayla in activeNow at ${new Date(probeMs).toISOString()}`);
  };
  for (const city of shortNightCities) {
    checks++;
    checkActiveMaghribNawafil(`${city.name} 2026-06-21`, daySchedule(city, summerSolstice, { highLatitudeRule: "recommended" }));
  }

  checks++;
  const equalPt = { ...meccaBase.pt, isha: new Date(meccaBase.pt.maghrib.getTime()) };
  const equalStations = coreStationsFromSchedule({ ...meccaBase, pt: equalPt }, { isAfterSunset: true });
  for (const id of ["nafila_maghrib", "ghufayla"]) {
    const st = equalStations.find(item => item.id === id);
    assert(!(!st || st.time.getTime() !== equalPt.isha.getTime() || st.time.getTime() > st.endTime.getTime()), `Equal maghrib===isha boundary: ${id} failed non-negative clamp`);
  }

  // 11. Oslo summer solstice under default Jafari + recommended: sunset < maghrib < isha < middleOfTheNight & active nawafil
  checks++;
  const osloSummer = daySchedule(ASTRO_CITIES.oslo, summerSolstice, { highLatitudeRule: "recommended" });
  if (!(osloSummer.pt.sunset < osloSummer.pt.maghrib && osloSummer.pt.maghrib < osloSummer.pt.isha && osloSummer.pt.isha < osloSummer.sunnah.middleOfTheNight)) {
    errors.push(`Oslo 2026-06-21 Jafari/recommended strict nocturnal order violated: sunset=${osloSummer.pt.sunset.toISOString()}, maghrib=${osloSummer.pt.maghrib.toISOString()}, isha=${osloSummer.pt.isha.toISOString()}, mid=${osloSummer.sunnah.middleOfTheNight.toISOString()}`);
  } else {
    checkActiveMaghribNawafil("Oslo 2026-06-21 Jafari/recommended", osloSummer);
  }

  // 12. Every core station satisfies time <= endTime across high-lat cities, solstices, rules, and showIshaOpt states
  for (const city of highLatCities) {
    for (const civil of highLatDates) {
      for (const rule of rules) {
        const s = daySchedule(city, civil, { highLatitudeRule: rule });
        for (const showIshaOpt of [false, true]) {
          checks++;
          for (const st of coreStationsFromSchedule(s, { showShuruq: true, showIshaOpt })) {
            assert(!(!isFiniteDate(st.time) || !isFiniteDate(st.endTime) || st.time.getTime() > st.endTime.getTime()), `${city.name} ${civil.year}-${civil.month}-${civil.day} ${rule} showIshaOpt=${showIshaOpt}: station ${st.id} inverted (${st.time?.toISOString()} > ${st.endTime?.toISOString()})`);
          }
        }
      }
    }
  }

  // 13. Reykjavik post-midnight sunset: stays in day phase (rollover=-1, isPreFajr=false) until prevPt.sunset passes
  checks++;
  const reykJune21 = daySchedule(ASTRO_CITIES.reykjavik, summerSolstice);
  const reykJune22 = daySchedule(ASTRO_CITIES.reykjavik, { year: 2026, month: 6, day: 22 });
  const beforePostMidSunset = new Date("2026-06-22T00:02:00Z");
  const ctxBeforeSunset = WorshipSchedule.resolveIslamicDayContext({ now: beforePostMidSunset, pt: reykJune22.pt, prevPt: reykJune21.pt, timeZone: ASTRO_CITIES.reykjavik.tz });
  assert(!(ctxBeforeSunset.solarPhase !== "day" || ctxBeforeSunset.isPreFajr !== false || ctxBeforeSunset.rollover !== -1), `Reykjavik 2026-06-22T00:02:00Z: expected day/isPreFajr=false/rollover=-1, got ${JSON.stringify({ solarPhase: ctxBeforeSunset.solarPhase, isPreFajr: ctxBeforeSunset.isPreFajr, rollover: ctxBeforeSunset.rollover })}`);
  const ctxAfterSunset = WorshipSchedule.resolveIslamicDayContext({ now: new Date(reykJune21.pt.sunset.getTime() + 5000), pt: reykJune22.pt, prevPt: reykJune21.pt, timeZone: ASTRO_CITIES.reykjavik.tz });
  assert(!(ctxAfterSunset.solarPhase !== "night" || ctxAfterSunset.isPreFajr !== true || ctxAfterSunset.rollover !== 0), `Reykjavik after post-midnight sunset: expected night/isPreFajr=true/rollover=0, got ${JSON.stringify({ solarPhase: ctxAfterSunset.solarPhase, isPreFajr: ctxAfterSunset.isPreFajr, rollover: ctxAfterSunset.rollover })}`);

  // 13b. High-latitude summer solstice with uncapped negative manual Fajr offset placing nextPt.fajr before civil midnight
  checks++;
  const londonNegFajrSettings = { adjustments: { fajr: -180 } };
  const londonJune20 = daySchedule(ASTRO_CITIES.london, { year: 2026, month: 6, day: 20 }, londonNegFajrSettings);
  const londonJune21 = daySchedule(ASTRO_CITIES.london, summerSolstice, londonNegFajrSettings);
  const londonMidnight = new Date("2026-06-21T00:00:00+01:00");
  assert(!(!(londonJune21.pt.fajr > londonJune20.pt.sunset && londonJune21.pt.fajr < londonMidnight)), `London solstice -180m Fajr setup expected nextPt.fajr between sunset and civil midnight, got sunset=${londonJune20.pt.sunset?.toISOString()} nextFajr=${londonJune21.pt.fajr?.toISOString()}`);
  const ctxLondonNight = WorshipSchedule.resolveIslamicDayContext({ now: new Date(Math.floor((londonJune20.pt.sunset.getTime() + londonJune21.pt.fajr.getTime()) / 2)), pt: londonJune20.pt, nextPt: londonJune21.pt, timeZone: ASTRO_CITIES.london.tz });
  assert(!(ctxLondonNight.solarPhase !== "night" || ctxLondonNight.sunsetRolled !== true || ctxLondonNight.rollover !== 1), `London solstice between sunset and nightEnd: expected solarPhase=night/sunsetRolled=true/rollover=1, got ${JSON.stringify({ solarPhase: ctxLondonNight.solarPhase, sunsetRolled: ctxLondonNight.sunsetRolled, rollover: ctxLondonNight.rollover })}`);
  for (const [label, probe] of [
    ["at nightEnd", londonJune21.pt.fajr],
    ["after nightEnd before midnight", new Date(Math.min(londonJune21.pt.fajr.getTime() + 5 * 60000, londonMidnight.getTime() - 60000))]
  ]) {
    const ctxLondonDay = WorshipSchedule.resolveIslamicDayContext({ now: probe, pt: londonJune20.pt, nextPt: londonJune21.pt, timeZone: ASTRO_CITIES.london.tz });
    assert(!(ctxLondonDay.solarPhase !== "day" || ctxLondonDay.sunsetRolled !== true || ctxLondonDay.isAfterSunset !== true || ctxLondonDay.rollover !== 1), `London solstice ${label}: expected solarPhase=day/sunsetRolled=true/rollover=1, got ${JSON.stringify({ solarPhase: ctxLondonDay.solarPhase, sunsetRolled: ctxLondonDay.sunsetRolled, rollover: ctxLondonDay.rollover })}`);
  }
  const ctxMissingNightEnd = WorshipSchedule.resolveIslamicDayContext({ now: new Date(londonJune20.pt.sunset.getTime() + 60000), pt: { sunset: londonJune20.pt.sunset }, nextPt: null, timeZone: ASTRO_CITIES.london.tz });
  assert(!(ctxMissingNightEnd.solarPhase !== "night" || ctxMissingNightEnd.nightEnd !== null || ctxMissingNightEnd.sunsetRolled !== true), `Post-sunset with missing nightEnd fallback: expected solarPhase=night/nightEnd=null/sunsetRolled=true, got ${JSON.stringify({ solarPhase: ctxMissingNightEnd.solarPhase, nightEnd: ctxMissingNightEnd.nightEnd, sunsetRolled: ctxMissingNightEnd.sunsetRolled })}`);

  // 14. Omitted timeZone parity with runtime local timezone in AstroEngine.computeDaySchedule
  checks++;
  const runtimeTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  if (TzDate.isValidTimeZone(runtimeTz)) {
    const omitted = AstroEngine.computeDaySchedule({ lat: -13.8333, lng: -171.7518 }, summerSolstice, { method: "Jafari" });
    const explicit = AstroEngine.computeDaySchedule({ lat: -13.8333, lng: -171.7518 }, summerSolstice, { method: "Jafari" }, { timeZone: runtimeTz });
    assert(omitted.pt.dhuhr.getTime() === explicit.pt.dhuhr.getTime(), `Omitted timeZone dhuhr (${omitted.pt.dhuhr.toISOString()}) differed from explicit runtime tz ${runtimeTz} (${explicit.pt.dhuhr.toISOString()})`);
  }

  // 15. Chronological night invariants under extreme unbounded manual offsets
  checks++;
  const najafDec = { year: 2026, month: 12, day: 15 };
  const negNight = daySchedule(ASTRO_CITIES.najaf, najafDec, { adjustments: { nightPrayer: -600 } });
  assert(negNight.pt.nightPrayer.getTime() === negNight.pt.sunset.getTime(), `nightPrayer=-600 must clamp to sunset (${negNight.pt.sunset.toISOString()}), got ${negNight.pt.nightPrayer.toISOString()}`);
  const posNight = daySchedule(ASTRO_CITIES.najaf, najafDec, { adjustments: { nightPrayer: 600 } });
  assert(posNight.pt.nightPrayer.getTime() === posNight.nextFajr.getTime(), `nightPrayer=+600 must clamp to nextFajr (${posNight.nextFajr.toISOString()}), got ${posNight.pt.nightPrayer.toISOString()}`);
  const saharPos = WorshipSchedule.buildCoreWorshipStations({ ...WorshipSchedule.resolveScheduleTimeContext({ now: new Date("2026-12-15T18:00:00Z"), baseTimes: posNight }) }).find(s => s.id === "sahar");
  assert(!(!saharPos || Math.round((saharPos.endTime.getTime() - saharPos.time.getTime()) / 60000) !== 45), "nightPrayer=+600 must preserve 45-minute Sahar window");
  const extremeFajr = daySchedule(ASTRO_CITIES.najaf, najafDec, { adjustments: { fajr: -800, maghrib: 600, isha: 600 } });
  assert(!(!(extremeFajr.pt.sunset < extremeFajr.sunnah.middleOfTheNight && extremeFajr.sunnah.middleOfTheNight < extremeFajr.sunnah.lastThirdOfTheNight && extremeFajr.sunnah.lastThirdOfTheNight < extremeFajr.nextFajr) || !hasNocturnalOrder(extremeFajr)), "Extreme fajr=-800 + maghrib/isha=+600 violated chronological night invariants");
  const collapsedBounds = PrayerTiming.computeNightBoundaries(new Date("2026-12-15T14:00:00Z"), new Date("2026-12-15T12:00:00Z"));
  assert(!(Number.isNaN(collapsedBounds.middleOfTheNight.getTime()) || collapsedBounds.middleOfTheNight.getTime() !== Date.parse("2026-12-15T14:00:00Z")), "PrayerTiming.computeNightBoundaries must return valid collapsed Date at sunset for inverted valid Dates");

  // 16. Nordic summer Maghrib 4.5-deg preservation & finite astronomical Fajr preservation above 48 deg
  for (const city of [ASTRO_CITIES.stockholm, ASTRO_CITIES.oslo, ASTRO_CITIES.helsinki]) {
    checkAltitudeParity(`${city.name} 2026-06-21 Jafari 4.5-deg Maghrib not preserved`, city, summerSolstice, "maghrib", -4.5, false);
  }
  for (const city of [ASTRO_CITIES.paris, ASTRO_CITIES.london, ASTRO_CITIES.berlin]) {
    checkAltitudeParity(`${city.name} 2026-05-15 finite 16-deg Fajr overridden`, city, { year: 2026, month: 5, day: 15 }, "fajr", -16, true);
  }

  // 17. Polar-circle (Tromso) and 55-deg MoonsightingCommittee continuity (no >60m jump)
  checks++;
  let prevTromso = null;
  for (let d = 0; d < 365; d++) {
    const dt = new Date(Date.UTC(2026, 0, 1 + d));
    const civil = { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
    const s = daySchedule(ASTRO_CITIES.tromso, civil);
    const base = Date.UTC(civil.year, civil.month - 1, civil.day);
    const cur = ["fajr", "sunrise", "dhuhr", "asr", "sunset", "maghrib", "isha"].map(k => (s.pt[k].getTime() - base) / MS_MIN);
    if (prevTromso) {
      for (let idx = 0; idx < cur.length; idx++) {
        if (Math.abs(cur[idx] - prevTromso[idx]) > 60) errors.push(`Tromso ${civil.year}-${civil.month}-${civil.day}: prayer[${idx}] jumped ${(cur[idx] - prevTromso[idx]).toFixed(1)} min`);
      }
    }
    prevTromso = cur;
  }
  checks++;
  const ms54 = daySchedule({ lat: 54.99, lng: 0, tz: "Europe/London" }, summerSolstice, { method: "MoonsightingCommittee" });
  const ms55 = daySchedule({ lat: 55.01, lng: 0, tz: "Europe/London" }, summerSolstice, { method: "MoonsightingCommittee" });
  assert(!(Math.abs(ms55.pt.fajr.getTime() - ms54.pt.fajr.getTime()) > MS_MIN || Math.abs(ms55.pt.isha.getTime() - ms54.pt.isha.getTime()) > MS_MIN), `MoonsightingCommittee 55-deg boundary jump: fajrDiff=${((ms55.pt.fajr - ms54.pt.fajr) / MS_MIN).toFixed(2)}m ishaDiff=${((ms55.pt.isha - ms54.pt.isha) / MS_MIN).toFixed(2)}m`);

  // 18. Post-midnight sunset getNextSunsetBoundary returns imminent prevSunset instead of skipping 24h
  checks++;
  const nextReykSunset = SunsetBoundary.getNextSunsetBoundary(beforePostMidSunset, ASTRO_CITIES.reykjavik, null, ASTRO_CITIES.reykjavik.tz);
  assert(!(!nextReykSunset || Math.abs(nextReykSunset.getTime() - reykJune21.pt.sunset.getTime()) > 1000), `Reykjavik getNextSunsetBoundary at 00:02Z must return imminent prevSunset (${reykJune21.pt.sunset.toISOString()}), got ${nextReykSunset?.toISOString()}`);

  // 19. Post-midnight sunset resolveScheduleTimeContext nextFajr, getPrayerPeriodBucket, and polar winter sunrise clamp (v179)
  checks++;
  const reykCtx = WorshipSchedule.resolveScheduleTimeContext({ now: beforePostMidSunset, baseTimes: reykJune22, prevBaseTimes: reykJune21 });
  assert(!(!reykCtx.nextFajr || reykCtx.nextFajr.getTime() !== reykJune22.pt.fajr.getTime()), `Reykjavik pre-prevSunset nextFajr must equal June 22 Fajr (${reykJune22.pt.fajr.toISOString()}), got ${reykCtx.nextFajr?.toISOString()}`);
  const reykBucket = PrayerTiming.getPrayerPeriodBucket(beforePostMidSunset, reykJune22);
  if (reykBucket !== 4.5 && reykBucket !== 4) errors.push(`Reykjavik pre-prevSunset getPrayerPeriodBucket must classify as daytime (4/4.5), got ${reykBucket}`);
  const tromsoWinter = daySchedule(ASTRO_CITIES.tromso, winterSolstice);
  const polarSunriseWin = WorshipSchedule.resolveClassifiedWindow("sunrise", { pt: tromsoWinter.pt, sunnah: tromsoWinter.sunnah, nextFajr: tromsoWinter.nextFajr, now: tromsoWinter.pt.sunrise, isAfterSunset: false, isPreFajr: false });
  assert(!(!polarSunriseWin || polarSunriseWin.end.getTime() > tromsoWinter.pt.dhuhr.getTime()), `Polar winter sunrise window must clamp to Dhuhr (${tromsoWinter.pt.dhuhr.toISOString()}), got ${polarSunriseWin?.end?.toISOString()}`);

  // 20. SeventhOfTheNight mid-latitude parity & smooth polar Asr / TwilightAngle Maghrib transitions (v179)
  for (const midCity of [ASTRO_CITIES.baghdad, { name: "NewYork", lat: 40.7128, lng: -74.006, tz: "America/New_York" }]) {
    checks++;
    const mSched = daySchedule(midCity, summerSolstice, { highLatitudeRule: "MiddleOfTheNight" });
    const sSched = daySchedule(midCity, summerSolstice, { highLatitudeRule: "SeventhOfTheNight" });
    assert(!(mSched.pt.fajr.getTime() !== sSched.pt.fajr.getTime() || mSched.pt.isha.getTime() !== sSched.pt.isha.getTime()), `${midCity.name} June 21 SeventhOfTheNight altered finite mid-latitude Fajr/Isha`);
  }
  checks++;
  let prevAsrHanafi = null;
  let prevMagTwilightSpan = null;
  for (let d = 0; d < 365; d++) {
    const dt = new Date(Date.UTC(2026, 0, 1 + d));
    const civil = { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
    const base = Date.UTC(civil.year, civil.month - 1, civil.day);
    const sHanafi = daySchedule(ASTRO_CITIES.tromso, civil, { madhab: "Hanafi" });
    const sTw = daySchedule(ASTRO_CITIES.tromso, civil, { highLatitudeRule: "TwilightAngle" });
    const asrTod = (sHanafi.pt.asr.getTime() - base) / MS_MIN;
    const magSpan = (sTw.pt.maghrib.getTime() - sTw.pt.sunset.getTime()) / MS_MIN;
    if (prevAsrHanafi !== null && Math.abs(asrTod - prevAsrHanafi) > 20) errors.push(`Tromso Hanafi Asr jumped ${(asrTod - prevAsrHanafi).toFixed(1)}m on ${civil.year}-${civil.month}-${civil.day}`);
    if (prevMagTwilightSpan !== null && Math.abs(magSpan - prevMagTwilightSpan) > 15) errors.push(`Tromso TwilightAngle Maghrib span jumped ${(magSpan - prevMagTwilightSpan).toFixed(1)}m on ${civil.year}-${civil.month}-${civil.day}`);
    prevAsrHanafi = asrTod;
    prevMagTwilightSpan = magSpan;
  }

  // 21. Wave 9 Batch 24 (v186): Maghrib invariant under negative Isha offset / 0-deg Isha angle, high-lat Sahar >= midnight, MoonsightingCommittee 18-deg & seasonal Isha
  checks++;
  const najafBaseMag = daySchedule(ASTRO_CITIES.najaf, najafDec);
  const najafNegIsha = daySchedule(ASTRO_CITIES.najaf, najafDec, { adjustments: { isha: -120 } });
  assert(najafNegIsha.pt.maghrib.getTime() === najafBaseMag.pt.maghrib.getTime(), `Negative Isha offset (-120m) shifted Maghrib earlier: expected ${najafBaseMag.pt.maghrib.toISOString()}, got ${najafNegIsha.pt.maghrib.toISOString()}`);
  const najafZeroIshaAngle = daySchedule(ASTRO_CITIES.najaf, najafDec, { method: "Other", customAngles: { fajr: 16, maghrib: 4.5, isha: 0 } });
  assert(najafZeroIshaAngle.pt.maghrib.getTime() === najafBaseMag.pt.maghrib.getTime(), `Custom 0-deg Isha angle shifted Maghrib earlier: expected ${najafBaseMag.pt.maghrib.toISOString()}, got ${najafZeroIshaAngle.pt.maghrib.toISOString()}`);
  checks++;
  for (const city of shortNightCities) {
    const s = daySchedule(city, summerSolstice);
    const sahar = coreStationsFromSchedule(s, { isAfterSunset: true }).find(st => st.id === "sahar");
    assert(!(!sahar || sahar.time.getTime() < s.sunnah.middleOfTheNight.getTime()), `${city.name} summer Sahar started before legal midnight: sahar=${sahar?.time?.toISOString()} mid=${s.sunnah.middleOfTheNight.toISOString()}`);
  }
  checks++;
  const meccaMsWinter = daySchedule(ASTRO_CITIES.mecca, winterSolstice, { method: "MoonsightingCommittee" });
  const mecca18IshaMs = solveAltitudeMs(winterSolstice, ASTRO_CITIES.mecca, -18, false);
  assert(Math.abs(meccaMsWinter.pt.isha.getTime() - mecca18IshaMs) <= 1000, `Mecca winter MoonsightingCommittee Isha must use 18-deg twilight (${new Date(mecca18IshaMs).toISOString()}), got ${meccaMsWinter.pt.isha.toISOString()}`);
  const londonMsSummer = daySchedule(ASTRO_CITIES.london, summerSolstice, { method: "MoonsightingCommittee" });
  const londonMsIshaSpanMin = (londonMsSummer.pt.isha.getTime() - londonMsSummer.pt.sunset.getTime()) / MS_MIN;
  assert(!(!(londonMsIshaSpanMin > 78 && londonMsIshaSpanMin < 84)), `London summer MoonsightingCommittee seasonal Isha span expected ~80.8m (d=75+6.14*lat/55), got ${londonMsIshaSpanMin.toFixed(2)}m`);

  // 22. TwilightAngle Isha solar-depression margin blend & uniform 2.5-deg polar blend band continuity
  for (const tc of [
    { name: "London 2026-05-25", ...ASTRO_CITIES.london, civil: { year: 2026, month: 5, day: 25 } },
    { name: "Frankfurt 2026-06-10", lat: 50.1109, lng: 8.6821, tz: "Europe/Berlin", civil: { year: 2026, month: 6, day: 10 } },
    { name: "Falklands 2026-11-25", lat: -51.6977, lng: -57.8517, tz: "Atlantic/Stanley", civil: { year: 2026, month: 11, day: 25 } }
  ]) {
    checkAltitudeParity(`${tc.name} Jafari 14-deg Isha prematurely clamped`, tc, tc.civil, "isha", -14, false);
  }
  checks++;
  {
    const jun20 = { year: 2026, month: 6, day: 20 };
    const londonJun20 = daySchedule(ASTRO_CITIES.london, jun20, { highLatitudeRule: "recommended" });
    const diffMin = (solveAltitudeMs(jun20, ASTRO_CITIES.london, -14, false) - londonJun20.pt.isha.getTime()) / MS_MIN;
    assert(!(!(diffMin >= 0 && diffMin < 40)), `London 2026-06-20 Jafari Isha must blend smoothly and eliminate 60.37m early clamp (diff=${diffMin.toFixed(2)}m)`);
  }

  for (const city of [
    { ...ASTRO_CITIES.reykjavik, maxFajrJump: 15, maxIshaJump: 20, maxMidJump: 15 },
    { ...ASTRO_CITIES.oulu, maxFajrJump: 15, maxIshaJump: 20, maxMidJump: 15 },
    { ...ASTRO_CITIES.tromso, maxFajrJump: 25, maxIshaJump: 25, maxMidJump: 20 },
    { ...ASTRO_CITIES.copenhagen, maxFajrJump: 10, maxIshaJump: 12, maxMidJump: 10 },
    { ...ASTRO_CITIES.stockholm, maxFajrJump: 12, maxIshaJump: 15, maxMidJump: 12 }
  ]) {
    checks++;
    let prevFajr = null, prevIsha = null, prevMid = null;
    let maxFajrDelta = 0, maxIshaDelta = 0, maxMidDelta = 0;
    for (let d = 0; d < 365; d++) {
      const dt = new Date(Date.UTC(2026, 0, 1 + d));
      const civil = { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
      const base = Date.UTC(civil.year, civil.month - 1, civil.day);
      const s = daySchedule(city, civil, { highLatitudeRule: "recommended" });
      if (!hasNocturnalOrder(s)) errors.push(`${city.name} ${civil.year}-${civil.month}-${civil.day}: invalid sunset<=maghrib<=isha<midnight order`);
      const fajrTod = (s.pt.fajr.getTime() - base) / MS_MIN;
      const ishaTod = (s.pt.isha.getTime() - base) / MS_MIN;
      const midTod = (s.sunnah.middleOfTheNight.getTime() - base) / MS_MIN;
      if (prevFajr !== null) {
        maxFajrDelta = Math.max(maxFajrDelta, Math.abs(fajrTod - prevFajr));
        maxIshaDelta = Math.max(maxIshaDelta, Math.abs(ishaTod - prevIsha));
        maxMidDelta = Math.max(maxMidDelta, Math.abs(midTod - prevMid));
      }
      prevFajr = fajrTod; prevIsha = ishaTod; prevMid = midTod;
    }
    if (maxFajrDelta >= city.maxFajrJump) errors.push(`${city.name} 2026 max 1-day Fajr jump ${maxFajrDelta.toFixed(2)}m >= ${city.maxFajrJump}m`);
    if (maxIshaDelta >= city.maxIshaJump) errors.push(`${city.name} 2026 max 1-day Isha jump ${maxIshaDelta.toFixed(2)}m >= ${city.maxIshaJump}m`);
    if (maxMidDelta >= city.maxMidJump) errors.push(`${city.name} 2026 max 1-day midnight jump ${maxMidDelta.toFixed(2)}m >= ${city.maxMidJump}m`);
  }

  for (const method of Object.keys(AstroEngine.METHOD_PRESETS)) {
    checks++;
    for (const tc of [ASTRO_CITIES.london, ASTRO_CITIES.oulu]) {
      const s = daySchedule(tc, summerSolstice, { method, highLatitudeRule: "recommended" });
      if (!hasNocturnalOrder(s)) errors.push(`Preset ${method} at lat ${tc.lat} solstice violated sunset<=maghrib<=isha<midnight`);
    }
  }

  // 23. Negative manual Maghrib offsets honored with Asr floor while preserving sea-level sunset & interval Isha shifts
  {
    const testDate = { year: 2026, month: 3, day: 15 };
    const negMagPresets = ["MuslimWorldLeague", "Egyptian", "Karachi", "UmmAlQura", "Qatar", "Singapore", "NorthAmerica", "Kuwait", "Dubai", "MoonsightingCommittee", "Turkey"];
    for (const method of negMagPresets) {
      checks++;
      const base = daySchedule(ASTRO_CITIES.baghdad, testDate, { method });
      const neg10 = daySchedule(ASTRO_CITIES.baghdad, testDate, { method, adjustments: { maghrib: -10 } });
      const magDeltaMin = Math.round((neg10.pt.maghrib.getTime() - base.pt.maghrib.getTime()) / MS_MIN);
      if (magDeltaMin !== -10) errors.push(`Preset ${method} maghrib=-10m expected -10m shift, got ${magDeltaMin}m`);
      if (neg10.pt.sunset.getTime() !== base.pt.sunset.getTime()) errors.push(`Preset ${method} maghrib=-10m must keep sea-level pt.sunset unchanged`);
      if (neg10.sunnah.middleOfTheNight.getTime() !== base.sunnah.middleOfTheNight.getTime()) errors.push(`Preset ${method} maghrib=-10m must keep sunnah.middleOfTheNight unchanged`);
      assert(!(!(neg10.pt.asr <= neg10.pt.maghrib && neg10.pt.maghrib <= neg10.pt.isha && neg10.pt.isha < neg10.sunnah.middleOfTheNight)), `Preset ${method} maghrib=-10m violated asr<=maghrib<=isha<middleOfTheNight`);
      if (method === "UmmAlQura" || method === "Qatar") {
        const ishaDeltaMin = Math.round((neg10.pt.isha.getTime() - base.pt.isha.getTime()) / MS_MIN);
        const intervalMin = Math.round((neg10.pt.isha.getTime() - neg10.pt.maghrib.getTime()) / MS_MIN);
        assert(!(ishaDeltaMin !== -10 || intervalMin !== 90), `Interval preset ${method} maghrib=-10m expected isha shift -10m & 90m interval, got shift=${ishaDeltaMin}m interval=${intervalMin}m`);
      }
    }
    checks++;
    const otherBase = daySchedule(ASTRO_CITIES.baghdad, testDate, { method: "Other", customAngles: { fajr: 18, maghrib: 0, isha: 17 } });
    const otherNeg10 = daySchedule(ASTRO_CITIES.baghdad, testDate, { method: "Other", customAngles: { fajr: 18, maghrib: 0, isha: 17 }, adjustments: { maghrib: -10 } });
    if (Math.round((otherNeg10.pt.maghrib.getTime() - otherBase.pt.maghrib.getTime()) / MS_MIN) !== -10) errors.push("Other (maghribAngle=0) maghrib=-10m must shift Maghrib earlier by 10 minutes");
    if (otherNeg10.pt.sunset.getTime() !== otherBase.pt.sunset.getTime()) errors.push("Other (maghribAngle=0) maghrib=-10m must preserve sea-level sunset");

    checks++;
    const extremeNeg = daySchedule(ASTRO_CITIES.baghdad, testDate, { method: "UmmAlQura", adjustments: { maghrib: -600 } });
    assert(extremeNeg.pt.maghrib.getTime() === extremeNeg.pt.asr.getTime(), `Extreme maghrib=-600m must clamp to Asr (${extremeNeg.pt.asr.toISOString()}), got ${extremeNeg.pt.maghrib.toISOString()}`);
    assert(!(!(extremeNeg.pt.asr <= extremeNeg.pt.maghrib && extremeNeg.pt.maghrib <= extremeNeg.pt.isha && extremeNeg.pt.isha < extremeNeg.sunnah.middleOfTheNight)), "Extreme maghrib=-600m violated asr<=maghrib<=isha<middleOfTheNight");
  }

  // 24. Precomputed Umm al-Qura 21-year table (1440-1460 AH) ICU parity + zero-Intl fast path
  {
    const DAY_MS = 86400000;
    const OrigDTF = Intl.DateTimeFormat;
    const icuFmt = new OrigDTF("en-u-ca-islamic-umalqura-nu-latn", { year: "numeric", month: "numeric", day: "numeric", timeZone: "UTC" });
    const parseIcu = utcDay => {
      const parts = icuFmt.formatToParts(new Date(utcDay * DAY_MS + 43200000));
      let y = 0, m = 0, d = 0;
      for (const p of parts) {
        if (p.type === "year") y = Number.parseInt(p.value, 10);
        else if (p.type === "month") m = Number.parseInt(p.value, 10);
        else if (p.type === "day") d = Number.parseInt(p.value, 10);
      }
      return { year: y, month: m, day: d };
    };
    let uaqIntlCalls = 0;
    withPatched(Intl, {
      DateTimeFormat: function PatchedDTF(...args) {
        if (typeof args[0] === "string" && args[0].includes("islamic-umalqura")) uaqIntlCalls++;
        return new OrigDTF(...args);
      }
    }, () => {
      checks++;
      assert(HIJRI_CONFIG.calendarEngine === "islamic-umalqura", `HIJRI_CONFIG.calendarEngine must report islamic-umalqura (got ${HIJRI_CONFIG.calendarEngine})`);
      const dec25 = computeAutoHijriDate(new Date("2026-12-25T12:00:00Z"), 0, "UTC");
      assert(dec25.year === 1448 && dec25.month === 7 && dec25.day === 16, `2026-12-25 must resolve to 1448-07-16 (got ${JSON.stringify(dec25)})`);
      let curUtcDay = Math.floor(Date.UTC(2018, 8, 11) / DAY_MS);
      for (let y = 1440; y <= 1460; y++) {
        for (let m = 1; m <= 12; m++) {
          const icuStart = parseIcu(curUtcDay);
          assert(icuStart.year === y && icuStart.month === m && icuStart.day === 1, `ICU start mismatch for ${y}-${m}: got ${JSON.stringify(icuStart)}`);
          const gDate = new Date(curUtcDay * DAY_MS + 43200000);
          const gotStart = computeAutoHijriDate(gDate, 0, "UTC");
          assert(gotStart.year === y && gotStart.month === m && gotStart.day === 1, `Precomputed fromGregorian mismatch at ${y}-${m}-01: got ${JSON.stringify(gotStart)}`);
          const gotLen = monthLen(y, m);
          const icu30 = parseIcu(curUtcDay + 29);
          const expectedLen = (icu30.year === y && icu30.month === m && icu30.day === 30) ? 30 : 29;
          assert(gotLen === expectedLen, `Precomputed monthLen(${y}, ${m}) expected ${expectedLen}, got ${gotLen}`);
          const rev = hijriToGregorian(y, m, 1, gDate, 0);
          const expectedG = new Date(curUtcDay * DAY_MS);
          assert(rev.getFullYear() === expectedG.getUTCFullYear() && rev.getMonth() === expectedG.getUTCMonth() && rev.getDate() === expectedG.getUTCDate(), `hijriToGregorian(${y},${m},1) mismatch`);
          curUtcDay += expectedLen;
        }
      }
      assert(uaqIntlCalls === 0, `In-window (1440-1460 AH) Umm al-Qura lookups must perform 0 Intl.DateTimeFormat("islamic-umalqura") calls (got ${uaqIntlCalls})`);
      // Out-of-window fallback (1435 AH & 1465 AH) seamlessly uses lazy Intl
      const len1435 = monthLen(1435, 9);
      const len1465 = monthLen(1465, 9);
      assert((len1435 === 29 || len1435 === 30) && (len1465 === 29 || len1465 === 30), `Out-of-window monthLen fallback failed: 1435=${len1435}, 1465=${len1465}`);
    });
  }

  // 25. Precomputed IANA timezone rules & pure-arithmetic Arabic clock ICU parity + zero-Intl hot path
  {
    const OrigDTF = Intl.DateTimeFormat;
    const refCivil = (d, tz) => {
      const parts = new OrigDTF("en-US", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: tz }).formatToParts(d);
      let y = 0, m = 0, day = 0;
      for (const p of parts) {
        if (p.type === "year") y = Number(p.value);
        else if (p.type === "month") m = Number(p.value);
        else if (p.type === "day") day = Number(p.value);
      }
      return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    };
    const refClock = (d, tz, withSec) => {
      const opts = { hour: "2-digit", minute: "2-digit", hour12: true };
      if (withSec) opts.second = "2-digit";
      if (tz) opts.timeZone = tz;
      return new OrigDTF("ar-IQ-u-nu-latn", opts).format(d);
    };
    const testZones = [
      "UTC", "GMT", "Etc/GMT", "Etc/GMT-3", "Etc/GMT+5", "Etc/GMT-14", "Etc/GMT+12",
      "Asia/Baghdad", "Asia/Tehran", "Asia/Kolkata", "Asia/Kathmandu", "Asia/Tokyo",
      "America/New_York", "America/Indiana/Indianapolis", "America/Los_Angeles",
      "Europe/London", "Europe/Berlin", "Australia/Sydney", "Pacific/Auckland"
    ];
    const dstSamples = [
      new Date("2026-01-15T05:30:45Z"),
      new Date("2026-03-08T06:59:30Z"), // US spring-forward -30s
      new Date("2026-03-08T07:00:30Z"), // US spring-forward +30s
      new Date("2026-03-29T00:59:30Z"), // EU/UK spring-forward -30s
      new Date("2026-03-29T01:00:30Z"), // EU/UK spring-forward +30s
      new Date("2026-06-21T23:45:12Z"),
      new Date("2026-10-25T00:59:30Z"), // EU/UK fall-back -30s
      new Date("2026-10-25T01:00:30Z"), // EU/UK fall-back +30s
      new Date("2026-11-01T05:59:30Z"), // US fall-back -30s
      new Date("2026-11-01T06:00:30Z"), // US fall-back +30s
      new Date("2026-12-31T23:59:59Z")
    ];

    let hotIntlCalls = 0;
    withPatched(Intl, {
      DateTimeFormat: function PatchedDTF(...args) {
        hotIntlCalls++;
        return new OrigDTF(...args);
      }
    }, () => {
      checks++;
      // Cold validation of canonical IANA zones, UTC, Etc/GMT+-N must perform 0 Intl.DateTimeFormat calls
      for (const tz of testZones) {
        assert(TzDate.isValidTimeZone(tz) === true, `TzDate.isValidTimeZone(${tz}) must return true`);
      }
      // Civil date, zoned noon, shiftCalendarDate, and clock formatting parity across zones & DST boundaries
      for (const tz of testZones) {
        for (const dt of dstSamples) {
          const gotCivil = TzDate.getCivilDate(dt, tz);
          const expKey = refCivil(dt, tz);
          assert(gotCivil.key === expKey, `TzDate.getCivilDate(${dt.toISOString()}, ${tz}) expected ${expKey}, got ${gotCivil.key}`);
          const noon = TzDate.civilDateToZonedNoon(gotCivil, tz);
          assert(TzDate.getCivilDate(noon, tz).key === expKey, `TzDate.civilDateToZonedNoon(${expKey}, ${tz}) drifted to ${TzDate.getCivilDate(noon, tz).key}`);
          const noonParts = TzDate.getZonedClockParts(noon, tz);
          assert(noonParts && noonParts.hour === 12 && noonParts.minute === 0, `TzDate.civilDateToZonedNoon(${expKey}, ${tz}) expected 12:00 local, got ${JSON.stringify(noonParts)}`);
          const gotT = fmtTime(dt, tz);
          const expT = refClock(dt, tz, false);
          assert(gotT === expT, `fmtTime(${dt.toISOString()}, ${tz}) expected ${JSON.stringify(expT)}, got ${JSON.stringify(gotT)}`);
          const gotTS = fmtTimeWithSeconds(dt, tz);
          const expTS = refClock(dt, tz, true);
          assert(gotTS === expTS, `fmtTimeWithSeconds(${dt.toISOString()}, ${tz}) expected ${JSON.stringify(expTS)}, got ${JSON.stringify(gotTS)}`);
        }
        const shifted = TzDate.shiftCalendarDate(dstSamples[0], 1, tz);
        assert(TzDate.isValidDateObj(shifted), `TzDate.shiftCalendarDate failed for ${tz}`);
      }
      // All 24 hours character-for-character parity (including 12:xx ص and 12:xx م) + empty local timezone
      for (let h = 0; h < 24; h++) {
        const dt = new Date(Date.UTC(2026, 5, 15, h, 7, 9));
        assert(fmtTime(dt, "UTC") === refClock(dt, "UTC", false), `fmtTime 24h parity mismatch at h=${h}`);
        assert(fmtTimeWithSeconds(dt, "UTC") === refClock(dt, "UTC", true), `fmtTimeWithSeconds 24h parity mismatch at h=${h}`);
        assert(fmtTime(dt, "") === refClock(dt, "", false), `fmtTime local parity mismatch at h=${h}`);
        assert(fmtTimeWithSeconds(dt, "") === refClock(dt, "", true), `fmtTimeWithSeconds local parity mismatch at h=${h}`);
      }
      assert(hotIntlCalls === 0, `In-window canonical IANA TZ + Arabic clock hot paths must perform 0 Intl.DateTimeFormat constructions (got ${hotIntlCalls})`);

      // Out-of-window year (2015) and legacy IANA alias (US/Eastern) fall back transparently to Intl
      const oldDt = new Date("2015-07-04T16:30:00Z");
      assert(TzDate.getCivilDate(oldDt, "America/New_York").key === refCivil(oldDt, "America/New_York"), "Out-of-window (2015) getCivilDate fallback mismatch");
      assert(fmtTime(oldDt, "America/New_York") === refClock(oldDt, "America/New_York", false), "Out-of-window (2015) fmtTime fallback mismatch");
      assert(TzDate.isValidTimeZone("US/Eastern") === true, "Legacy alias US/Eastern must validate via fallback");
      assert(fmtTime(dstSamples[5], "US/Eastern") === refClock(dstSamples[5], "US/Eastern", false), "Legacy alias US/Eastern fmtTime fallback mismatch");
      assert(TzDate.isValidTimeZone("Invalid/Zone_XYZ") === false, "Invalid timezone must return false");
    });
  }

  return validatorResult("astro-engine", errors, `${checks} astronomical checks passed (high-lat twilight clamping, midnight order, date-line anchoring, mid-lat 0.0s parity)`);
}

// --- Schedule, Occasions & Fasting Taxonomy Validator ---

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
  if (opts.coords !== undefined) state.coords = opts.coords;
  if (opts.location !== undefined) state.location = opts.location;
  if (opts.cityTimeZone !== undefined) state.cityTimeZone = opts.cityTimeZone;
  if (opts.calcSettings !== undefined) state.calcSettings = opts.calcSettings;
  if (opts.autoHijri) state.hijri = computeAutoHijriDate(now);
  else if (opts.hijri !== undefined) state.hijri = opts.hijri ? { ...opts.hijri } : null;
  for (const k of ["hijriOffset", "showShuruq", "showAsrFadila", "showIshaOpt", "hijriDayBuckets", "calendarSchedule"]) {
    if (opts[k] !== undefined) state[k] = opts[k];
  }
  if (opts.invalidate) (coreHooks.invalidateWorshipCache || invalidateWorshipCache)();
  else worshipCache.key = "";
  const stations = buildWorshipStations(now);
  return {
    stations,
    core: worshipCache.coreStations || stations.filter(s => s && s.isCore),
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

function validateScheduleBuckets(datasets) {
  const { errors, assert, check, jsonEq } = createAssert();
  const { full, schedule, buckets } = datasets ?? loadCoreDatasets();

  if (!check(!(!schedule || typeof schedule !== "object" || Array.isArray(schedule)), "data/calendar_schedule.json must be a JSON object")) return { name: "schedule-buckets", ok: false, errors, summary: "invalid schedule" };
  if (!check(!(!buckets || typeof buckets !== "object" || Array.isArray(buckets)), "data/hijri_day_buckets.json must be a JSON object")) return { name: "schedule-buckets", ok: false, errors, summary: "invalid buckets" };

  const fullById = new Map(full.map(item => [String(item.id), item]));
  const expected = createEmptyBuckets();

  // Explicit rule: structural_note entries (such as IDs 2, 216, 402) are intentionally
  // excluded from hijri_day_buckets.json because runtime lookup filters to
  // displayable practices (entry_kind === "practice").
  const excludedStructuralNotes = [];
  let indexedPracticeCount = 0;

  for (const [idStr, rules] of Object.entries(schedule)) {
    const id = Number(idStr);
    if (!check(Number.isInteger(id), `calendar_schedule.json has non-integer ID key: ${idStr}`)) continue;
    if (!check(!(!Array.isArray(rules) || rules.length === 0), `ID ${id}: calendar_schedule.json entry must be a non-empty array of rules`)) continue;

    const item = fullById.get(idStr);
    if (!check(item, `ID ${id}: scheduled in calendar_schedule.json but missing from mafatih_full.json`)) continue;

    // Validate every rule schema regardless of entry_kind
    for (let i = 0; i < rules.length; i++) {
      const r = rules[i];
      if (!check(!(!r || typeof r !== "object" || !VALID_RULE_TYPES.has(r.type)), `ID ${id} rule[${i}]: invalid or unknown rule type ${JSON.stringify(r?.type)}`)) continue;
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
      jsonEq(actNorm, expNorm, "hijri_day_buckets.monthly_last_day mismatch");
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
    if (!check(!(!actualSection || typeof actualSection !== "object" || Array.isArray(actualSection)), `data/hijri_day_buckets.json missing section '${section}'`)) continue;
    const allKeys = new Set([...expectedKeys, ...Object.keys(actualSection)]);
    for (const k of allKeys) {
      const expNorm = normBucket(expected[section][k]);
      const actRaw = actualSection[k];
      if (actRaw && typeof actRaw === "object") {
        assert(!(Array.isArray(actRaw.eve_after_sunset) && actRaw.eve_after_sunset.length === 0), `hijri_day_buckets.${section}["${k}"] must omit empty eve_after_sunset array`);
        assert(!(Array.isArray(actRaw.daytime) && actRaw.daytime.length === 0), `hijri_day_buckets.${section}["${k}"] must omit empty daytime array`);
      }
      const actNorm = normBucket(actRaw);
      jsonEq(actNorm, expNorm, `hijri_day_buckets.${section}["${k}"] mismatch`);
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

  return validatorResult("schedule-buckets", errors, `${indexedPracticeCount} practice entries indexed with 0 bucket diffs${noteSuffix}`);
}

function indexOfId(list, id) {
  return list.findIndex(st => st && st.id === id);
}

function validateScheduleOrdering(datasets) {
  const { errors, assert } = createAssert();

  const resolved = resolveDatasets(datasets);
  const { full, buckets, schedule } = resolved;

  withCatalogEnv(
    resolved,
    {
      includeDailyItems: false,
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

    // 4. 23 Ramadan (1448-09-23) eve_deeds drawer ordering: Laylat al-Qadr (m-164, m-173) ahead of all-Ramadan (m-130..m-138, m-176; m-139 excluded)
    const qadrEveNow = new Date("2027-03-01T16:30:00Z"); // 19:30+03:00 (after sunset)
    const qadrEveDeeds = WorshipSchedule.sortDrawerDeeds(
      qadrEveNow,
      buildSlice(qadrEveNow, { hijri: { year: 1448, month: 9, day: 23 } }).stations.filter(st => st.rawItem && st.parentStationId === "eve_deeds")
    );
    const [idx164, idx173] = ["m-164", "m-173"].map(id => indexOfId(qadrEveDeeds, id));
    assert(idx164 !== -1 && idx173 !== -1, `23 Ramadan eve_deeds must include Laylat al-Qadr m-164 (${idx164}) and m-173 (${idx173})`);
    assert(indexOfId(qadrEveDeeds, "m-139") === -1, "23 Ramadan eve_deeds must exclude duplicate m-139 (canonical_id=176)");
    const allRamadanIndices = [];
    for (let id = 130; id <= 138; id++) {
      const idx = indexOfId(qadrEveDeeds, `m-${id}`);
      if (idx !== -1) allRamadanIndices.push({ id: `m-${id}`, idx });
    }
    assert(allRamadanIndices.length > 0, "23 Ramadan eve_deeds should include all-Ramadan deeds (m-130..m-138)");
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

  return validatorResult("schedule-ordering", errors, "Default Ja'fari tartib (dhuhr<asr, maghrib<isha), Friday/occasion anytimeDeeds priority, and 23 Ramadan / Friday Eve eve_deeds specificity ordering verified");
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

function validateOccasionFallback(datasets) {
  const { errors, assert } = createAssert();

  const { full, buckets, schedule } = resolveDatasets(datasets);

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

    for (const sc of scenarios) {
      const idsBucketed = collectIds(sc.now, { hijri: sc.hijri, hijriDayBuckets: buckets, calendarSchedule: schedule });
      const idsNoBuckets = collectIds(sc.now, { hijri: sc.hijri, hijriDayBuckets: null, calendarSchedule: null });

      assert(idsBucketed.size >= sc.expectMinCount, `${sc.label} bucketed mode surfaced too few items (${idsBucketed.size})`);
      assert(idsNoBuckets.size > 0, `${sc.label} null-buckets fallback must still render daily/weekly baseline items`);
      for (const reqId of sc.expectIncludeIds || []) {
        assert(idsBucketed.has(reqId), `${sc.label} bucketed mode must include ID ${reqId}`);
      }
      for (const excId of sc.expectExcludeIds || []) {
        assert(!idsBucketed.has(excId), `${sc.label} bucketed mode must exclude ID ${excId}`);
        assert(!idsNoBuckets.has(excId), `${sc.label} null-buckets fallback must exclude ID ${excId}`);
      }
    }

    // Dedicated ew.eve_dates bucketed check for ID 120 & ID 51 on 15 Shaban eve
    const shaban15EveNow = new Date("2027-01-22T16:30:00Z"); // 19:30+03:00 after sunset
    const shaban15Bucketed = collectIds(shaban15EveNow, { hijri: { year: 1448, month: 8, day: 15 }, hijriDayBuckets: buckets, calendarSchedule: schedule });
    assert(shaban15Bucketed.has(120), "15 Shaban eve bucketed mode must include ID 120");
    assert(shaban15Bucketed.has(51), "15 Shaban eve bucketed mode must include ID 51 (Dua Kumayl)");

    const eidChecks = [
      { label: "Eid al-Fitr (10-1)", hijri: { year: 1448, month: 10, day: 1 }, now: new Date("2027-03-09T07:00:00Z") },
      { label: "Eid al-Adha (12-10)", hijri: { year: 1448, month: 12, day: 10 }, now: new Date("2027-05-16T07:00:00Z") },
      { label: "Eid al-Ghadir (12-18)", hijri: { year: 1448, month: 12, day: 18 }, now: new Date("2027-05-24T07:00:00Z") }
    ];
    for (const check of eidChecks) {
      assert(collectIds(check.now, { hijri: check.hijri, hijriDayBuckets: buckets, calendarSchedule: schedule }).has(304), `${check.label} bucketed mode must include ID 304 (Dua al-Nudbah)`);
    }

    // Canonical timed-deed date-rule edge cases and shared +10m omitted after-prayer offset in state.js
    {
      // 1. weekdays without weekday_occurrence
      const wdMatch = resolveTimedDeedPhaseMatch(
        { recurrence: "annual", hijri_month: 7, weekdays: [5] },
        { dayHijri: { year: 1448, month: 7, day: 18 }, nextNightHijri: { year: 1448, month: 7, day: 19 }, civilDow: 5, dayMonthLen: 30, nightMonthLen: 30 }
      );
      assert(wdMatch.matchDay === true && wdMatch.matchNight === false, `weekdays without weekday_occurrence must match any matching weekday in month (got ${JSON.stringify(wdMatch)})`);
      const wdMiss = resolveTimedDeedPhaseMatch(
        { recurrence: "annual", hijri_month: 7, weekdays: [5] },
        { dayHijri: { year: 1448, month: 7, day: 19 }, nextNightHijri: { year: 1448, month: 7, day: 20 }, civilDow: 6, dayMonthLen: 30, nightMonthLen: 30 }
      );
      assert(wdMiss.matchDay === false, `weekdays without weekday_occurrence must not match non-matching weekday (got ${JSON.stringify(wdMiss)})`);

      // 2. all_month without hijri_month must not match arbitrarily
      const allMonthNoMonth = resolveTimedDeedPhaseMatch(
        { recurrence: "annual", all_month: true },
        { dayHijri: { year: 1448, month: 4, day: 10 }, nextNightHijri: { year: 1448, month: 4, day: 11 }, civilDow: 2, dayMonthLen: 29, nightMonthLen: 29 }
      );
      assert(allMonthNoMonth.matchDay === false && allMonthNoMonth.matchNight === false, `all_month without hijri_month must not match (got ${JSON.stringify(allMonthNoMonth)})`);

      // 3. monthly dates combined with include_eve
      const monthlyDatesEve = resolveTimedDeedPhaseMatch(
        { recurrence: "monthly", dates: [{ hijri_day: 13 }, { hijri_day: 14 }], include_eve: true },
        { dayHijri: { year: 1448, month: 5, day: 13 }, nextNightHijri: { year: 1448, month: 5, day: 14 }, civilDow: 3, dayMonthLen: 30, nightMonthLen: 30 }
      );
      assert(monthlyDatesEve.matchDay === true && monthlyDatesEve.matchNight === true, `monthly dates + include_eve must match both day and eve (got ${JSON.stringify(monthlyDatesEve)})`);

      // 4. annual nocturnal-anchor inference
      const annualNocturnal = resolveTimedDeedPhaseMatch(
        { recurrence: "annual", hijri_month: 9, hijri_day: 23, start_anchor: "sunset" },
        { dayHijri: { year: 1448, month: 9, day: 22 }, nextNightHijri: { year: 1448, month: 9, day: 23 }, civilDow: 4, dayMonthLen: 30, nightMonthLen: 30 }
      );
      assert(annualNocturnal.matchDay === false && annualNocturnal.matchNight === true, `annual nocturnal start_anchor must infer eve-only match (got ${JSON.stringify(annualNocturnal)})`);

      // 5. shared prayer-trigger start offset defaults: -5 before (honoring explicit 0), 0 during, +10 after
      assert(resolvePrayerTriggerStartOffset({ trigger_position: "before" }) === -5, "Omitted before prayer-trigger offset must default to -5");
      assert(resolvePrayerTriggerStartOffset({ trigger_position: "before", start_offset_mins: 0 }) === 0, "Explicit 0 before prayer-trigger offset must be honored");
      assert(resolvePrayerTriggerStartOffset({ trigger_position: "before", start_offset_mins: -5 }) === -5, "Negative before prayer-trigger offset must be preserved");
      assert(resolvePrayerTriggerStartOffset({ trigger_position: "before", start_offset_mins: 5 }) === -5, "Positive before prayer-trigger offset must fall back to -5");
      assert(resolvePrayerTriggerStartOffset({ trigger_position: "during" }) === 0, "Omitted during prayer-trigger offset must default to 0");
      assert(resolvePrayerTriggerStartOffset({ trigger_position: "after" }) === 10, "Omitted after prayer-trigger offset must default to +10");
      assert(resolvePrayerTriggerStartOffset({}) === 10, "Default omitted prayer-trigger offset must default to +10");

      // 5b. per-window Hijri day filtering helper
      assert(matchesWindowHijriDay({ start_anchor: "fajr" }, { year: 1448, month: 12, day: 9 }) === true, "Window without Hijri day bounds must match any day");
      assert(matchesWindowHijriDay({ hijri_day_range: { start: 1, end: 8 } }, null) === true, "Window with Hijri day bounds must match when Hijri context is null");
      assert(matchesWindowHijriDay({ hijri_day_range: { start: 1, end: 8 } }, { year: 1448, month: 12, day: 8 }) === true, "Window with hijri_day_range 1..8 must match day 8");
      assert(matchesWindowHijriDay({ hijri_day_range: { start: 1, end: 8 } }, { year: 1448, month: 12, day: 9 }) === false, "Window with hijri_day_range 1..8 must exclude day 9");
      assert(matchesWindowHijriDay({ hijri_days: [1, 5, 9] }, { year: 1448, month: 12, day: 5 }) === true, "Window with hijri_days [1,5,9] must match day 5");
      assert(matchesWindowHijriDay({ hijri_days: [1, 5, 9] }, { year: 1448, month: 12, day: 6 }) === false, "Window with hijri_days [1,5,9] must exclude day 6");

      const dhuhrTime = new Date("2026-06-25T09:10:00Z");
      const firedAfter = resolveTimedDeedFireTimesForItem(
        { id: 9999, execution_window: { recurrence: "daily", prayer_triggers: ["dhuhr"], trigger_position: "after" } },
        { dhuhr: dhuhrTime },
        {},
        { matchDay: true, matchNight: false }
      );
      assert(firedAfter.length === 1 && firedAfter[0].time.getTime() === dhuhrTime.getTime() + 10 * 60000, "resolveTimedDeedFireTimesForItem must default omitted after-prayer offset to +10 minutes");

      // 6. Cross-path parity between visitTimedDeedTriggersForDay, resolveTimedDeedInstancesForDay, and resolveTimedDeedFireTimesForItem across all 4 branches
      const parityPt = {
        fajr: new Date("2026-06-25T01:45:00Z"),
        sunrise: new Date("2026-06-25T03:00:00Z"),
        dhuhr: new Date("2026-06-25T09:10:00Z"),
        asr: new Date("2026-06-25T12:40:00Z"),
        sunset: new Date("2026-06-25T15:20:00Z"),
        maghrib: new Date("2026-06-25T15:35:00Z"),
        isha: new Date("2026-06-25T16:50:00Z")
      };
      const paritySunnah = {
        middleOfTheNight: new Date("2026-06-25T20:30:00Z"),
        lastThirdOfTheNight: new Date("2026-06-25T22:15:00Z")
      };
      const parityItems = [
        {
          id: 9901,
          title: "عمل الساعة الشمسية",
          schedule_mode: "timed",
          execution_window: { recurrence: "daily", start_anchor: "day_hour", day_hour: 3, start_offset_mins: 5 }
        },
        {
          id: 9902,
          title: "عمل بعد الصلوات",
          schedule_mode: "timed",
          execution_window: { recurrence: "daily", prayer_triggers: ["fajr", "dhuhr", "maghrib"], trigger_position: "after", start_offset_mins: 7 }
        },
        {
          id: 9903,
          title: "عمل نوافذ متعددة",
          schedule_mode: "timed",
          execution_window: {
            recurrence: "daily",
            windows: [
              { start_anchor: "sunrise", start_offset_mins: 15, phase: "day", weekdays: [4] },
              { start_anchor: "sunset", end_anchor: "next_fajr", start_offset_mins: 0, weekdays: [5] },
              { start_anchor: "dhuhr", start_offset_mins: 0, phase: "day", weekdays: [1] }
            ]
          }
        },
        {
          id: 9904,
          title: "عمل افتراضي ليلي",
          schedule_mode: "timed",
          execution_window: { recurrence: "daily", is_eve: true, start_anchor: "fajr", start_offset_mins: 10 }
        },
        {
          id: 9905,
          title: "عمل افتراضي نهاري",
          schedule_mode: "timed",
          execution_window: { recurrence: "daily", start_anchor: "asr", start_offset_mins: -5 }
        }
      ];
      const parityDayOpts = {
        items: parityItems,
        schedule: { pt: parityPt, sunnah: paritySunnah },
        dayHijri: { year: 1448, month: 1, day: 10 },
        nextNightHijri: { year: 1448, month: 1, day: 11 },
        civilDow: 4,
        dayMonthLen: 30,
        nightMonthLen: 30
      };
      const visitedTriggers = [];
      visitTimedDeedTriggersForDay(parityDayOpts, (it, fireMs, slotMin) => {
        visitedTriggers.push({ id: it.id, fireMs, slotKey: String(slotMin) });
      });
      const resolvedInstances = resolveTimedDeedInstancesForDay(parityDayOpts);
      assert(visitedTriggers.length === 8 && resolvedInstances.length === 8, `Cross-path parity expected 8 triggers across 4 branches (visited=${visitedTriggers.length}, instances=${resolvedInstances.length})`);
      for (let idx = 0; idx < visitedTriggers.length; idx++) {
        const v = visitedTriggers[idx];
        const inst = resolvedInstances[idx];
        assert(v.id === inst.id && v.fireMs === inst.time.getTime() && v.slotKey === inst.slotKey, `Cross-path parity mismatch at index ${idx}: visited=${JSON.stringify(v)} vs instance=${JSON.stringify({ id: inst.id, fireMs: inst.time.getTime(), slotKey: inst.slotKey })}`);
      }
      const multiCount9902 = resolvedInstances.filter(x => x.id === 9902 && x.multiTrigger === true).length;
      const multiCount9903 = resolvedInstances.filter(x => x.id === 9903 && x.multiTrigger === true).length;
      const singleCount9901 = resolvedInstances.filter(x => x.id === 9901 && x.multiTrigger === false).length;
      assert(multiCount9902 === 3 && multiCount9903 === 2 && singleCount9901 === 1, `multiTrigger flags mismatch (9902=${multiCount9902}, 9903=${multiCount9903}, 9901=${singleCount9901})`);
      for (const it of parityItems) {
        const direct = resolveTimedDeedFireTimesForItem(it, parityPt, paritySunnah, { matchDay: true, matchNight: true, civilDow: 4, nightDow: 5 });
        const fromDay = resolvedInstances.filter(x => x.id === it.id);
        assert(direct.length === fromDay.length && direct.every((d, k) => d.time.getTime() === fromDay[k].time.getTime() && d.slotKey === fromDay[k].slotKey && d.triggerKey === fromDay[k].triggerKey && d.isNight === fromDay[k].isNight), `Direct resolveTimedDeedFireTimesForItem must match resolveTimedDeedInstancesForDay for item #${it.id}`);
      }

      // 7. Shared tz-calc.js fire-time & Hijri occasion helpers: nocturnal-anchor semantics, 4 branches, and sunrise->fajr fallback
      assert(isNocturnalWindowAnchor("sunset", "next_fajr") === true, "isNocturnalWindowAnchor must treat sunset..next_fajr as nocturnal");
      assert(isNocturnalWindowAnchor("sunset", "maghrib") === false && isNocturnalWindowAnchor("sunset", undefined) === false, "isNocturnalWindowAnchor must treat sunset without next_fajr as non-nocturnal");
      assert(isNocturnalWindowAnchor("maghrib") === true && isNocturnalWindowAnchor("isha") === true && isNocturnalWindowAnchor("midnight") === true && isNocturnalWindowAnchor("last_third") === true, "isNocturnalWindowAnchor must treat maghrib/isha/midnight/last_third as nocturnal");

      const collectSharedTriggers = (ew, opts) => {
        const out = [];
        visitExecutionWindowFireTimesMs(ew, parityPt, paritySunnah, opts, (fireMs, triggerKey, isNight) => {
          out.push({ fireMs, triggerKey, isNight });
        });
        return out;
      };
      // Default branch: sunset alone is daytime (matchDay only), sunset + next_fajr is nocturnal (matchNight only)
      const sunsetDayOnly = collectSharedTriggers({ start_anchor: "sunset", end_anchor: "maghrib" }, { matchDay: true, matchNight: false });
      const sunsetDaySkippedAtNight = collectSharedTriggers({ start_anchor: "sunset", end_anchor: "maghrib" }, { matchDay: false, matchNight: true });
      const sunsetEvePaired = collectSharedTriggers({ start_anchor: "sunset", end_anchor: "next_fajr" }, { matchDay: false, matchNight: true });
      const sunsetEveSkippedByDay = collectSharedTriggers({ start_anchor: "sunset", end_anchor: "next_fajr" }, { matchDay: true, matchNight: false });
      assert(sunsetDayOnly.length === 1 && sunsetDayOnly[0].fireMs === parityPt.sunset.getTime() && sunsetDayOnly[0].isNight === false && sunsetDaySkippedAtNight.length === 0, `Default sunset without next_fajr must fire only on matchDay with isNight=false (day=${JSON.stringify(sunsetDayOnly)}, night=${JSON.stringify(sunsetDaySkippedAtNight)})`);
      assert(sunsetEvePaired.length === 1 && sunsetEvePaired[0].fireMs === parityPt.sunset.getTime() && sunsetEvePaired[0].isNight === true && sunsetEveSkippedByDay.length === 0, `Default sunset with next_fajr must fire only on matchNight with isNight=true (night=${JSON.stringify(sunsetEvePaired)}, day=${JSON.stringify(sunsetEveSkippedByDay)})`);
      // Windows branch: explicit w.phase === "day" keeps isNight=false even if anchor is nocturnal
      const explicitDayWin = collectSharedTriggers(
        { windows: [{ start_anchor: "sunset", end_anchor: "next_fajr", phase: "day", weekdays: [4] }] },
        { matchDay: true, matchNight: false, civilDow: 4, nightDow: 5 }
      );
      assert(explicitDayWin.length === 1 && explicitDayWin[0].isNight === false && explicitDayWin[0].triggerKey === "sunset_0", `Window with explicit phase='day' must preserve isNight=false and check civilDow (got ${JSON.stringify(explicitDayWin)})`);
      // Hijri occasion fire-time offsets: sunrise+30m, fallback to fajr+60m when sunrise is missing, maghrib+15m
      const occWithSunrise = resolveHijriOccasionFireTimesMs(parityPt);
      assert(occWithSunrise.dayMs === parityPt.sunrise.getTime() + 30 * 60000 && occWithSunrise.eveMs === parityPt.maghrib.getTime() + 15 * 60000, `resolveHijriOccasionFireTimesMs must return sunrise+30m and maghrib+15m (got ${JSON.stringify(occWithSunrise)})`);
      const ptNoSunrise = { fajr: parityPt.fajr, maghrib: parityPt.maghrib };
      const occFallbackFajr = resolveHijriOccasionFireTimesMs(ptNoSunrise);
      assert(occFallbackFajr.dayMs === parityPt.fajr.getTime() + 60 * 60000 && occFallbackFajr.eveMs === parityPt.maghrib.getTime() + 15 * 60000, `resolveHijriOccasionFireTimesMs must fall back to fajr+60m when sunrise is missing (got ${JSON.stringify(occFallbackFajr)})`);
      const occDayResolved = resolveHijriOccasionsForDay({
        dayHijri: { year: 1448, month: 1, day: 10 },
        nextNightHijri: { year: 1448, month: 9, day: 1 },
        pt: ptNoSunrise
      });
      assert(occDayResolved.length === 2 && occDayResolved[0].time.getTime() === occFallbackFajr.dayMs && occDayResolved[1].time.getTime() === occFallbackFajr.eveMs, `resolveHijriOccasionsForDay must delegate to resolveHijriOccasionFireTimesMs including sunrise->fajr fallback (got ${JSON.stringify(occDayResolved)})`);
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

  return validatorResult("occasion-fallback", errors, "buildWorshipStations fallback parity verified for annual day, annual eve, and monthly occasions (with and without calendarSchedule) plus cache-key invalidation");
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

function validateOccasionNotificationRouting(datasets) {
  const { errors, assert } = createAssert();

  const { full, buckets, schedule } = resolveDatasets(datasets);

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
      datasets: { full, buckets, schedule },
      includeDailyItems: false,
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
          title: "تذكير بمناسبة هجرية — إعمالي",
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
      withPatched(state, { showShuruq: state.showShuruq }, () => {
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
      });
    }
  );

  assert(payloadChecked, "SW schedule payload serialization check must execute");

  return validatorResult("occasion-notification-routing", errors, `All 18 major Hijri occasions (5 eve + 4 mixed timed + 9 untimed daytime) and 16 dual-phase daytime/eve occasions verified with zero duplication in #dailyUntimedWrap`);
}

const TAQIB_IDS = [131, 132, 133, 134, 416, 418, 419, 420, 421, 423, 424, 429, 430, 431, 432, 433, 434, 574, 575];
const OFF_TIMES_PAGE_IDS = [405, 406, 407, 480, 505];

async function validateFastingTaxonomy(datasets) {
  const { errors, assert } = createAssert();
  const { full, buckets, schedule } = resolveDatasets(datasets);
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
      presets: ["tracker"],
      elements: [
        ["trackerExcusedGuidance", "div", { hidden: true }],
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
        storage,
        dom: { doc: trackerDoc },
        globals: { setTimeout: () => 1, clearTimeout: () => {} },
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
  runSourceChecks(assert, { amlJs }, [{
    file: "amlJs",
    mustInclude: ["async function resolveCanonicalDeed(", "syncDeedUrlId(", "visited.has(canonicalId)"].map(t => [t, "assets/js/pages/aml.js must define resolveCanonicalDeed with visited-ID cycle guard and syncDeedUrlId URL normalization"])
  }]);
  const fnMatch = amlJs.match(/async function resolveCanonicalDeed\([\s\S]*?\n\}/);
  assert(Boolean(fnMatch), "Could not locate resolveCanonicalDeed in assets/js/pages/aml.js");
  if (fnMatch) {
    const resolveCanonicalDeed = runInVmSandbox(`(${fnMatch[0]})`, { fetchCombinedDeedRecord: async () => null }, "assets/js/pages/aml.js#resolveCanonicalDeed").result;
    const deed20 = readJson(`data/details/chunk_${Math.floor(20 / DETAIL_CHUNK_STEP)}.json`)["20"];
    const deed35 = readJson(`data/details/chunk_${Math.floor(35 / DETAIL_CHUNK_STEP)}.json`)["35"];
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
      datasets: { full, buckets, schedule },
      dataById: byId,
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
        assert(Boolean(imsakAfter && iftarAfter) && imsakAfter.time.getTime() === ptR.fajr.getTime() - 10 * 60000 && iftarAfter.time.getTime() === ptR.maghrib.getTime(), "After Maghrib (before 12:00 AM) fasting stations must remain on the current civil day");
        const afterMidnightNow = new Date("2027-02-15T21:05:00Z"); // 00:05 Baghdad next civil day
        const nextDayStations = buildSlice(afterMidnightNow, { invalidate: true }).stations;
        const imsakNext = nextDayStations.find(s => s.id === "imsak");
        const iftarNext = nextDayStations.find(s => s.id === "iftar");
        assert(Boolean(imsakNext && iftarNext) && imsakNext.time.getTime() > afterMidnightNow.getTime() && iftarNext.time.getTime() > afterMidnightNow.getTime(), "After 12:00 AM midnight the page must roll over to the new civil day's imsak and iftar");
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
        { file: "assets/js/alert-sync.js", mustExclude: [['"bayn"', "alert-sync.js must not reference bayn"]] },
        { file: "assets/js/pages/times-sections.js", mustInclude: [["worship-section-divider", "times-sections.js must render worship-section-divider"]], mustExclude: [["shelf-deed-pill", "times-sections.js must remove shelf-deed-pill from #dailyUntimedWrap"], ["worship-group-divider", "times-sections.js must remove .worship-group-divider"]] },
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
      for (const id of [36, 408, 571, 572, 573]) assert(phaseOf(id) === "before", `Deed ${id} must be a before-prayer deed (got ${phaseOf(id)})`);
      for (const id of [364, 439, 440, 442, 443, 446, 577, 578]) assert(phaseOf(id) === "during", `Deed ${id} must be a during-prayer deed (got ${phaseOf(id)})`);
      for (const id of [3, 8, 365, 413, 424, 436, 437]) assert(phaseOf(id) === "after", `Deed ${id} must be an after-prayer deed (got ${phaseOf(id)})`);
      for (const id of [404, 444, 558, 559, 560, 561, 562, 672, 674, 675, 696]) assert(phaseOf(id) === "general", `Non-trigger deed ${id} must default to the general phase (got ${phaseOf(id)})`);
    }
  );

  return validatorResult("fasting-taxonomy", errors, `${CANONICAL_SHELF_ORDER.length} categories (incl. تعلم), fasting classification + imsak/iftar stations + filters, 12 standalone day-hour deeds, monthly deeds (#207/#209) without dead isMonthly, morning_deeds grouped drawer + empty hiding, and نافلة الصبح attachment verified`);
}

const POST_PRAYER_IDS = [413, 424, 436, 437, 131, 132, 133];
const DAILY_POST_PRAYER_IDS = [413, 424, 436, 437];
const DAILY_PRE_PRAYER_IDS = [408];
const BEDTIME_ISHA_IDS = [444, 558, 559, 560, 675, 696];
const DAYTIME_DUAL_PHASE_IDS = [191, 192, 195, 196, 238];
const MORNING_EVENING_IDS = [9, 447, 448, 552, 554, 556, 557];
const GHUROOB_EVENING_IDS = [9, 447, 448, 554, 556, 557];
const MULTI_HOUR_SUNRISE_IDS = [304, 207, 257, 258, 259, 261, 262];

function buildContextForTimestamp(now, showShuruqOrOpts = false) {
  const opts = typeof showShuruqOrOpts === "boolean" ? { showShuruq: showShuruqOrOpts } : (showShuruqOrOpts || {});
  const coords = opts.coords || BAGHDAD_COORDS;
  const timeZone = opts.timeZone || BAGHDAD_TZ;
  const calcSettings = opts.calcSettings || PrayerTiming.DEFAULT_TIMING_SETTINGS;
  const compute = d => PrayerTiming.computePrayerTimes(coords, d, calcSettings, { timeZone });
  const baseTimes = compute(now);
  const prevBaseTimes = compute(PrayerTiming.shiftCalendarDate(now, -1, timeZone));
  const nextBaseTimes = compute(PrayerTiming.shiftCalendarDate(now, 1, timeZone));
  const showAsrFadila = Boolean(opts.showAsrFadila);
  const showIshaOpt = Boolean(opts.showIshaOpt);
  const scheduleCtx = WorshipSchedule.resolveScheduleTimeContext({
    now,
    baseTimes,
    prevBaseTimes,
    nextBaseTimes,
    showAsrFadila,
    showIshaOpt
  });
  const coreStations = WorshipSchedule.buildCoreWorshipStations({
    ...scheduleCtx,
    showShuruq: Boolean(opts.showShuruq),
    showAsrFadila,
    showIshaOpt,
    ...(opts.isRamadan !== undefined ? { isRamadan: Boolean(opts.isRamadan) } : {})
  });
  const dayCtx = WorshipSchedule.resolveIslamicDayContext({
    now,
    pt: scheduleCtx.calendarDayPt,
    prevPt: prevBaseTimes.pt,
    nextPt: nextBaseTimes.pt,
    timeZone
  });
  const daySpanMs = Math.max(3600000, scheduleCtx.schedulePt.sunset - scheduleCtx.schedulePt.sunrise);
  const timingCtx = {
    ...scheduleCtx,
    pt: scheduleCtx.schedulePt,
    eveningSunset: scheduleCtx.eveSunset,
    sunnah: scheduleCtx.eveningSunnah,
    ongoingSunnah: scheduleCtx.ongoingNight,
    nightStart: dayCtx.nightStart,
    nightEnd: dayCtx.nightEnd,
    solarPhase: opts.solarPhase || dayCtx.solarPhase,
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
  const { errors, assert, check } = createAssert();
  const { full, buckets } = resolveDatasets(datasets, ["full", "buckets"]);

  if (!check(!(!Array.isArray(full) || full.length === 0), "data/mafatih_full.json must be a non-empty array")) return { name: "dynamic-station-attachment", ok: false, errors, summary: "empty dataset" };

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

  withCatalogEnv(
    { full, buckets },
    {
      dataById: byId,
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
      {
        // Pre-Fajr (01:00 Asia/Baghdad, after legal midnight): isOngoingEveningBeforeLegalMidnight is false, so maghrib/isha anchors
        // resolve on today's upcoming evening (eveningPt) rather than yesterday's ended prevPt.
        const tPreFajr0100 = new Date("2026-02-18T22:00:00Z"); // 01:00 Asia/Baghdad on 2026-02-19
        const ctxPreFajr0100 = buildContextForTimestamp(tPreFajr0100);
        const pfCtx = ctxPreFajr0100.scheduleCtx;
        assert(pfCtx.isPreFajr && !pfCtx.isOngoingEveningBeforeLegalMidnight && pfCtx.prevPt && pfCtx.eveningPt, "Pre-Fajr 01:00 context must expose isPreFajr=true and isOngoingEveningBeforeLegalMidnight=false");
        for (const id of [106, 150, 181]) {
          for (const matchedAsEve of [true, false]) {
            const r = resolveDeedStationDirect(byId.get(id), ctxPreFajr0100, matchedAsEve);
            assert(r.resolvedWindow && r.resolvedWindow.start.getTime() === pfCtx.eveningPt.maghrib.getTime() && r.resolvedWindow.end.getTime() === pfCtx.eveningPt.isha.getTime(), `Pre-Fajr 01:00 (after legal midnight) eve ID ${id} (matchedAsEve=${matchedAsEve}): expected upcoming eveningPt maghrib->isha (got ${r.resolvedWindow?.start?.toISOString()}..${r.resolvedWindow?.end?.toISOString()})`);
          }
        }
        // Before legal midnight (high-lat Madrid summer 00:15, isOngoingEveningBeforeLegalMidnight=true): ongoing-night prevPt maghrib->isha is retained.
        {
          const tMadrid0015 = new Date("2026-06-18T22:15:00Z"); // 00:15 Europe/Madrid on 2026-06-19 (before legal midnight)
          const ctxMadrid0015 = buildContextForTimestamp(tMadrid0015, {
            coords: { lat: CITY_PRESETS.madrid.lat, lng: CITY_PRESETS.madrid.lng },
            timeZone: CITY_PRESETS.madrid.tz,
            isRamadan: false,
            solarPhase: "night"
          });
          const mCtx = ctxMadrid0015.scheduleCtx;
          assert(mCtx.isPreFajr && mCtx.isOngoingEveningBeforeLegalMidnight && mCtx.prevPt, "Madrid 00:15 context must expose isOngoingEveningBeforeLegalMidnight=true");
          for (const id of [106, 150, 181]) {
            const r = resolveDeedStationDirect(byId.get(id), ctxMadrid0015, true);
            assert(r.resolvedWindow && r.resolvedWindow.start.getTime() === mCtx.prevPt.maghrib.getTime() && r.resolvedWindow.end.getTime() === mCtx.prevPt.isha.getTime(), `Madrid 00:15 (before legal midnight) eve ID ${id}: expected ongoing night prevPt maghrib->isha (got ${r.resolvedWindow?.start?.toISOString()}..${r.resolvedWindow?.end?.toISOString()})`);
          }
        }
        for (const id of [6, 442]) {
          const r = resolveDeedStationDirect(byId.get(id), ctxPreFajr0100, false);
          assert(r.resolvedWindow && r.resolvedWindow.start > tPreFajr0100 && r.resolvedWindow.end.getTime() === pfCtx.eveningPt.isha.getTime(), `Pre-Fajr 01:00 daily ID ${id}: expected today's upcoming eveningPt window`);
        }
        {
          const r552 = resolveDeedStationDirect(byId.get(552), ctxPreFajr0100, false);
          assert(r552.resolvedWindow && r552.resolvedWindow.start > tPreFajr0100 && TzDate.getCivilDateKey(r552.resolvedWindow.start, BAGHDAD_TZ) === "2026-02-19", `Pre-Fajr 01:00 daily ID 552: expected upcoming 2026-02-19 window (got ${r552.resolvedWindow?.start?.toISOString()})`);
        }
      }
      for (const id of [4, 439]) {
        const r = resolveDeedStationDirect(byId.get(id), ctxDhuhr5, false);
        assert(r.resolvedWindow && r.resolvedWindow.end.getTime() === ctxDhuhr5.scheduleCtx.dayPt.asr.getTime(), `end_anchor='asr' ID ${id}: expected astronomical Asr end`);
      }
      {
        const r573 = resolveDeedStationDirect(byId.get(573), ctxDhuhr5, false);
        assert(r573.resolvedWindow && r573.resolvedWindow.start.getTime() === ctxDhuhr5.scheduleCtx.pt.dhuhr.getTime() && r573.resolvedWindow.end.getTime() === ctxDhuhr5.scheduleCtx.dayPt.asr.getTime(), "Zawal ID 573: expected dhuhr..asr post-Zawal window");
      }
      {
        // Round 63: #52 Friday Asr sub-window must follow civilDow across Thursday/Friday sunset rollover
        const thuPostSunset = new Date("2026-02-19T16:30:00Z"); // 19:30 Asia/Baghdad (Thursday night / Friday eve)
        const friDaytime = new Date("2026-02-20T12:00:00Z"); // 15:00 Asia/Baghdad (Friday afternoon)
        const friPostSunset = new Date("2026-02-20T16:30:00Z"); // 19:30 Asia/Baghdad (Friday night / Saturday eve)
        for (const [ts, expectInAsr, label] of [
          [thuPostSunset, false, "Thursday post-sunset (Friday eve)"],
          [friDaytime, true, "Friday daytime"],
          [friPostSunset, true, "Friday post-sunset (Saturday eve)"]
        ]) {
          invalidateWorshipCache();
          state.hijri = computeAutoHijriDate(ts);
          buildWorshipStations(ts);
          const asrDeeds = worshipCache.groupedMafatih.get("asr") || [];
          const has52 = asrDeeds.some(d => d.id === "m-52" || d.rawItem?.id === 52);
          assert(has52 === expectInAsr, `ID 52 in Asr drawer at ${label}: expected ${expectInAsr}, got ${has52}`);
        }
      }
      for (const id of [3, 104]) {
        const r = resolveDeedStationDirect(byId.get(id), ctxDhuhr5, false);
        assert(r.resolvedWindow && r.resolvedWindow.end.getTime() === ctxDhuhr5.scheduleCtx.dhuhrEnd.getTime(), `Five-prayer trigger ID ${id}: expected scheduleCtx.dhuhrEnd`);
      }
      assert(WorshipSchedule.resolveParentStationId( { id: 9999, title: "دعاء قبل النوم", main: "أعمال الليل", type: "أدعية", schedule_mode: "timed", schedule_anchor: "layl", execution_window: { recurrence: "daily", start_anchor: "isha", end_anchor: "midnight", start_offset_mins: 10, end_offset_mins: 0 } }, "timed", "layl", { isTalisman: false, isAntiSihr: false }, false, false, { resolvedWindow: { start: ctx1400.baseTimes.pt.isha, end: ctx1400.baseTimes.sunnah.middleOfTheNight, startAnchor: "isha", endAnchor: "midnight" }, coreStations: ctx1400.coreStations, now: t1400 } ) === "isha", "Pre-midnight window ending at midnight with legacy anchor 'layl' must resolve to 'isha'");
      {
        const ctx182Morning = buildContextForTimestamp(afterBayn);
        ctx182Morning.timingCtx.dayHijri = { year: 1448, month: 12, day: 5 };
        ctx182Morning.timingCtx.nextNightHijri = { year: 1448, month: 12, day: 6 };
        const m182 = resolveDeedStationDirect(byId.get(182), ctx182Morning, false);
        assert(m182.resolvedWindow?.startAnchor === "fajr" && m182.resolvedWindow?.endAnchor === "sunrise" && m182.parentStationId === "subh", "ID 182 morning: expected fajr->sunrise on subh");
        const ctx182Evening = buildContextForTimestamp(t1905);
        ctx182Evening.timingCtx.dayHijri = { year: 1448, month: 12, day: 5 };
        ctx182Evening.timingCtx.nextNightHijri = { year: 1448, month: 12, day: 6 };
        const g182 = resolveDeedStationDirect(byId.get(182), ctx182Evening, false);
        assert(g182.resolvedWindow?.startAnchor === "sunset" && g182.resolvedWindow?.endAnchor === "maghrib" && g182.parentStationId === "ghuroob", "ID 182 evening: expected sunset->maghrib on ghuroob");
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

      const endedMorning = new Set(["subh", "morning_deeds"]);
      const sliceScenarios = [
        {
          label: "14:00",
          now: t1400, hijri: null, showAsrFadila: false, showIshaOpt: false,
          rules: [
            { ids: DAILY_POST_PRAYER_IDS, parent: ["dhuhr", "asr"] },
            { ids: DAILY_PRE_PRAYER_IDS, parent: "asr" },
            { ids: [433], parent: "subh", triggerPos: "after" },
            { ids: [404, 410], parent: "morning_deeds", standalone: false },
            { ids: [461], parent: "anytime_daily" },
            { ids: [...BEDTIME_ISHA_IDS], parent: "anytime_daily" },
            { ids: [462, 463, 464, 465, 467], parent: "anytime_daily", untimed: true },
            { absent: [543, 405, 406, 407, 39, 391, 396, 397, 398, 399, 400, 412, 425] }
          ],
          check: sl => {
            let sawNonActive = false;
            for (const st of sl.stations.filter(s => !s.isCore && !s.untimed && s.time && s.endTime)) {
              if (!(t1400 >= st.time && t1400 <= st.endTime)) sawNonActive = true;
              else if (sawNonActive) { errors.push(`buildWorshipStations mafatihTimed not sorted active-first: ${st.id}`); break; }
            }
          }
        },
        {
          label: "19:05",
          now: t1905, hijri: null,
          rules: [
            { ids: [52, 447], parent: "ghuroob" },
            { absent: [39, 391, 396, 397, 398, 399, 400, 412, 425] }
          ],
          check: sl => {
            for (const id of MORNING_EVENING_IDS) {
              const entry = sl.map.get(id);
              const parentCore = entry ? getStationById(sl.core, entry.parentStationId) : null;
              assert(Boolean(entry) && !endedMorning.has(entry.parentStationId) && Boolean(parentCore) && t1905 <= parentCore.endTime, `19:05 ID ${id}: must attach to active evening station, got ${JSON.stringify(entry?.parentStationId)}`);
              if (GHUROOB_EVENING_IDS.includes(id)) assert(entry?.parentStationId === "ghuroob", `19:05 ID ${id}: expected ghuroob`);
              if (id === 552) assert(entry?.parentStationId === "maghrib", "19:05 ID 552: expected upcoming maghrib");
            }
          }
        },
        {
          label: "19:20",
          now: t1920, hijri: null,
          rules: [
            { ids: [...DAILY_POST_PRAYER_IDS, ...DAILY_PRE_PRAYER_IDS], parent: "maghrib" },
            { ids: [461], parent: "anytime_daily" },
            { ids: [...BEDTIME_ISHA_IDS], parent: "anytime_daily" },
            { ids: [441, 550, 9, 447, 448, 554, 556, 557], parent: "ghuroob", activeAt: t1920 },
            { absent: [39, 391, 396, 397, 398, 399, 400, 412, 425] }
          ],
          check: sl => {
            const ghuroob1920 = getStationById(sl.core, "ghuroob");
            assert(Boolean(ghuroob1920) && t1920 >= ghuroob1920.time && t1920 <= ghuroob1920.endTime, "19:20: ghuroob core station must stay active until eveningPt.maghrib");
          }
        },
        {
          label: "20:00",
          now: t2000, hijri: null,
          rules: [],
          check: sl => {
            for (const id of [441, 550]) {
              const st = sl.map.get(id);
              const durMins = st ? Math.round((st.endTime.getTime() - st.time.getTime()) / 60000) : -1;
              assert(Boolean(st) && TzDate.getCivilDateKey(st.time, BAGHDAD_TZ) === "2026-06-21" && durMins !== 30, `20:00 sunset->maghrib ID ${id}: must stay on current civil day (ended today) until 12:00 AM`);
            }
          }
        },
        {
          label: "10:30",
          now: t1030, hijri: null,
          rules: [{ ids: [453, 454], parent: "standalone_timed", standalone: true }]
        },
        {
          label: "fajr+5m",
          now: fajrPlus5, hijri: null,
          rules: [{ ids: [404, 410], parent: "morning_deeds", standalone: false }],
          check: sl => {
            assert(!getStationById(sl.core, "bayn"), "bayn core station must be completely removed");
          }
        },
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
            { ids: [433, 182], parent: "subh", triggerPos: "after" }, { ids: [408], parent: "subh" },
            { ids: [9, 404, 410, ...MORNING_OFFSET14_IDS], parent: "morning_deeds", standalone: false }
          ],
          check: sl => {
            const subhIds = new Set((worshipCache.groupedMafatih.get("subh") || []).map(d => d?.rawItem?.id));
            const morningIds = new Set((worshipCache.groupedMafatih.get("morning_deeds") || []).map(d => d?.rawItem?.id));
            const standaloneIds = new Set((sl.standaloneTimed || []).map(d => d?.rawItem?.id));
            const anytimeIds = new Set((worshipCache.anytimeDeeds || []).map(d => d?.rawItem?.id));
            assert(subhIds.has(182) && !standaloneIds.has(182) && !anytimeIds.has(182), "Fajr+5m: ID 182 must attach to subh drawer without duplicating as standalone_timed or anytimeDeeds");
            for (const id of [9, 404, 410, ...MORNING_OFFSET14_IDS]) {
              assert(morningIds.has(id), `Fajr+5m: morning_deeds drawer must include ID ${id}`);
              assert(!standaloneIds.has(id), `Fajr+5m: ID ${id} in morning_deeds must not duplicate as standalone_timed`);
              assert(!anytimeIds.has(id), `Fajr+5m: ID ${id} in morning_deeds must not duplicate in anytimeDeeds`);
            }
          }
        },
        {
          label: "Fajr+16m (12-5 Dhu al-Hijjah)",
          now: fajrPlus16, hijri: { year: 1448, month: 12, day: 5 },
          rules: [{ ids: [433, 182], parent: "subh", triggerPos: "after" }, { ids: [9, 404, 410, ...MORNING_OFFSET14_IDS], parent: "morning_deeds", standalone: false }]
        },
        {
          label: "Fajr+25m (12-5 Dhu al-Hijjah)",
          now: afterBayn, hijri: { year: 1448, month: 12, day: 5 },
          rules: [{ ids: [433, 182], parent: "subh", triggerPos: "after" }, { ids: [9, 404, 410, ...MORNING_OFFSET14_IDS], parent: "morning_deeds", standalone: false }]
        },
        {
          label: "Non-Friday (Sunday 2026-06-21) #52 drawer isolation",
          now: t1400, hijri: null, showAsrFadila: true, showIshaOpt: false,
          rules: [],
          check: sl => {
            assert((sl.grouped.get("morning_deeds") || []).some(d => d?.rawItem?.id === 52), "Non-Friday: #52 must appear in morning_deeds drawer");
            assert((sl.grouped.get("ghuroob") || []).some(d => d?.rawItem?.id === 52), "Non-Friday: #52 must appear in ghuroob drawer");
            assert(!(sl.grouped.get("asr") || []).some(d => d?.rawItem?.id === 52), "Non-Friday: #52 must NOT appear in asr drawer");
          }
        },
        ...[["5 Dhul-Hijjah Fajr+5m", fajrPlus5], ["5 Dhul-Hijjah 14:00", t1400], ["5 Dhul-Hijjah 19:05", t1905]].map(([lbl, dt]) => ({
          label: lbl,
          now: dt, hijri: { year: 1448, month: 12, day: 5 }, showAsrFadila: false, showIshaOpt: false,
          rules: [],
          check: sl => {
            assert((sl.grouped.get("subh") || []).some(d => d?.rawItem?.id === 182), `${lbl}: #182 must appear in subh drawer`);
            assert((sl.grouped.get("ghuroob") || []).some(d => d?.rawItem?.id === 182), `${lbl}: #182 must appear in ghuroob drawer`);
            assert(!(sl.grouped.get("morning_deeds") || []).some(d => d?.rawItem?.id === 182), `${lbl}: #182 must NOT appear in morning_deeds drawer`);
            assert(!(sl.grouped.get("maghrib") || []).some(d => d?.rawItem?.id === 182), `${lbl}: #182 must NOT appear in maghrib drawer`);
          }
        })),
        {
          label: "Ramadan last_third+10m",
          now: lastThirdPlus10, hijri: { year: 1447, month: 9, day: 21 }, showAsrFadila: false, showIshaOpt: false,
          rules: [],
          check: sl => {
            for (const id of [140, 141, 142, 144, 145]) {
              const st = sl.map.get(id);
              const parentCore = st ? getStationById(sl.core, st.parentStationId) : null;
              const parentCat = parentCore ? WorshipSchedule.getStationFilterCategory(parentCore) : null;
              assert(Boolean(st) && Boolean(parentCore) && lastThirdPlus10 >= parentCore.time && lastThirdPlus10 <= parentCore.endTime && parentCat !== "nightPrayer" && parentCat !== "nawafil", `Ramadan last_third+10m ID ${id}: expected active visible parent`);
            }
          }
        }
      ];

      for (const sc of sliceScenarios) {
        const sl = buildSlice(sc.now, sc);
        if (sc.rules?.length) checkAttachments(sc.label, sl.map, sc.rules);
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
            const expectedCnt = (lbl === "15 Sha'ban Eve" && id === 120) ? 2 : 1;
            assert(cnt === expectedCnt, `${lbl}: phase-tagged occasion deed #${id} expected ${expectedCnt} drawer placement(s) (attached ${cnt} times)`);
          }
        }

        // Round 48: unified prayer_triggers fanOutCandidates accuracy (per-drawer timestamps, primary taqibat ordering, dual-defined deeds, before-position #408)
        {
          const dhuhrNow = new Date("2026-12-26T09:30:00Z");
          const dhuhrSlice = buildSlice(dhuhrNow, { hijri: { year: 1448, month: 7, day: 16 } });
          const stationById = new Map(dhuhrSlice.core.map(s => [s.id, s]));
          const dhuhrStation = stationById.get("dhuhr");

          // During Dhuhr, subh/maghrib/isha drawers must have zero stale active Dhuhr-timestamped deeds,
          // and primary taqibat (m-8 in subh, m-6 in maghrib, m-7 in isha) must not be pushed behind active shared deeds
          for (const [stId, primaryId] of [["subh", "m-8"], ["maghrib", "m-6"], ["isha", "m-7"]]) {
            const drawerList = worshipCache.groupedMafatih.get(stId) || [];
            const activeInNonActiveDrawer = drawerList.filter(d => d?.time && d?.endTime && dhuhrNow >= d.time && dhuhrNow <= d.endTime);
            assert(activeInNonActiveDrawer.length === 0, `During Dhuhr, ${stId} drawer must have 0 active Dhuhr-timestamped deeds (got ${activeInNonActiveDrawer.map(d => d.id).join(",")})`);
            const sortedDrawer = WorshipSchedule.sortDrawerDeeds(dhuhrNow, drawerList);
            const primaryIdx = sortedDrawer.findIndex(d => d.id === primaryId);
            const sharedIdx = sortedDrawer.findIndex(d => d.id === "m-436");
            assert(primaryIdx >= 0 && sharedIdx >= 0, `Primary taqib ${primaryId} and shared m-436 must both exist in ${stId} drawer`);
            if (stId !== "subh") {
              assert(primaryIdx < sharedIdx, `During Dhuhr, primary taqib ${primaryId} (idx ${primaryIdx}) must rank ahead of shared m-436 (idx ${sharedIdx}) in ${stId} drawer`);
            }
            const shared436 = drawerList.find(d => d.id === "m-436");
            const targetCore = stationById.get(stId);
            assert(Boolean(shared436?.time) && shared436.time.getTime() !== dhuhrStation.time.getTime() && shared436.time.getTime() >= targetCore.time.getTime() && shared436.time.getTime() < targetCore.endTime.getTime(), `Shared deed m-436 in ${stId} drawer must carry ${stId}'s own window, not Dhuhr's`);
          }

          // Dual-defined #429 (fajr + maghrib): subh drawer must carry Subh's window, not Maghrib's
          const subh429 = (worshipCache.groupedMafatih.get("subh") || []).find(d => d?.rawItem?.id === 429);
          const maghrib429 = (worshipCache.groupedMafatih.get("maghrib") || []).find(d => d?.rawItem?.id === 429);
          assert(Boolean(subh429?.time) && Boolean(maghrib429?.time) && subh429.time.getTime() < stationById.get("subh").endTime.getTime() && maghrib429.time.getTime() >= stationById.get("maghrib").time.getTime(), "Dual-defined #429 must carry Subh's window in subh drawer and Maghrib's window in maghrib drawer");

          // before-position #408: must carry 5 distinct chronologically ordered pre-prayer windows across all 5 obligatory drawers
          const d408Starts = [];
          for (const stId of ["subh", "dhuhr", "asr", "maghrib", "isha"]) {
            const d408 = (worshipCache.groupedMafatih.get(stId) || []).find(d => d?.rawItem?.id === 408);
            assert(Boolean(d408?.time) && Boolean(d408?.endTime) && (d408.endTime.getTime() - d408.time.getTime()) === 10 * 60000, `Before-trigger #408 in ${stId} drawer must carry a 10-minute pre-prayer window`);
            d408Starts.push(d408.time.getTime());
          }
          for (let k = 1; k < d408Starts.length; k++) {
            assert(d408Starts[k] > d408Starts[k - 1], `Before-trigger #408 start times must strictly increase across obligatory drawers (${JSON.stringify(d408Starts)})`);
          }

          // Dual-defined Rajab (#104) & Ramadan (#131-#134) deeds must fan out to all 5 prayer drawers with per-prayer timestamps
          for (const [lbl, dt, hijri, ids] of [
            ["Rajab #104", new Date("2026-12-15T09:30:00Z"), { year: 1448, month: 7, day: 5 }, [104]],
            ["Ramadan #131-#134", new Date("2026-02-28T09:30:00Z"), { year: 1447, month: 9, day: 10 }, [131, 132, 133, 134]]
          ]) {
            const occSlice = buildSlice(dt, { hijri });
            const occCore = new Map(occSlice.core.map(s => [s.id, s]));
            for (const id of ids) {
              const seenTimes = new Set();
              for (const stId of ["subh", "dhuhr", "asr", "maghrib", "isha"]) {
                const entry = (worshipCache.groupedMafatih.get(stId) || []).find(d => d?.rawItem?.id === id);
                assert(Boolean(entry?.time) && Boolean(entry?.endTime), `${lbl}: #${id} must appear in ${stId} drawer with timestamps`);
                seenTimes.add(entry.time.getTime());
                const coreSt = occCore.get(stId);
                assert(entry.time.getTime() >= coreSt.time.getTime() && entry.time.getTime() <= coreSt.endTime.getTime(), `${lbl}: #${id} in ${stId} drawer must fall within ${stId}'s window`);
              }
              assert(seenTimes.size === 5, `${lbl}: #${id} must have 5 distinct per-prayer start timestamps across the 5 obligatory drawers (got ${seenTimes.size})`);
            }
          }

          // Round 67: Hijri month-boundary prayer_triggers phase filtering parity between buildWorshipStations and resolveTimedDeedInstancesForDay
          {
            const OBLIG_DRAWERS = ["subh", "dhuhr", "asr", "maghrib", "isha"];
            const TRIG_TO_DRAWER = { fajr: "subh", dhuhr: "dhuhr", asr: "asr", maghrib: "maghrib", isha: "isha" };
            const gIsoAt = (hijri, utcSuffix) => new Date(`${hijriToGregorian(hijri.year, hijri.month, hijri.day).toISOString().slice(0, 10)}${utcSuffix}`);
            const preRajab1 = addHijriDays({ year: 1448, month: 7, day: 1 }, -1);
            const preRamadan1 = addHijriDays({ year: 1448, month: 9, day: 1 }, -1);
            const boundaryCases = [
              ["1 Rajab Eve", gIsoAt(preRajab1, "T16:30:00Z"), { year: 1448, month: 7, day: 1 }, preRajab1, { year: 1448, month: 7, day: 1 }, [104, 436]],
              ["1 Rajab pre-Fajr", gIsoAt({ year: 1448, month: 7, day: 1 }, "T00:30:00Z"), { year: 1448, month: 7, day: 1 }, { year: 1448, month: 7, day: 1 }, { year: 1448, month: 7, day: 2 }, [104, 436]],
              ["30 Rajab Day", gIsoAt({ year: 1448, month: 7, day: 30 }, "T09:30:00Z"), { year: 1448, month: 7, day: 30 }, { year: 1448, month: 7, day: 30 }, { year: 1448, month: 8, day: 1 }, [104, 436]],
              ["30 Rajab pre-Fajr", gIsoAt({ year: 1448, month: 7, day: 30 }, "T00:30:00Z"), { year: 1448, month: 7, day: 30 }, { year: 1448, month: 7, day: 30 }, { year: 1448, month: 8, day: 1 }, [104, 436]],
              ["1 Ramadan Eve", gIsoAt(preRamadan1, "T16:30:00Z"), { year: 1448, month: 9, day: 1 }, preRamadan1, { year: 1448, month: 9, day: 1 }, [131, 132, 133, 134, 150, 436]],
              ["1 Ramadan pre-Fajr", gIsoAt({ year: 1448, month: 9, day: 1 }, "T00:30:00Z"), { year: 1448, month: 9, day: 1 }, { year: 1448, month: 9, day: 1 }, { year: 1448, month: 9, day: 2 }, [131, 132, 133, 134, 150, 436]],
              ["29 Ramadan Day", gIsoAt({ year: 1448, month: 9, day: 29 }, "T09:30:00Z"), { year: 1448, month: 9, day: 29 }, { year: 1448, month: 9, day: 29 }, { year: 1448, month: 10, day: 1 }, [131, 132, 133, 134, 436]],
              ["29 Ramadan pre-Fajr", gIsoAt({ year: 1448, month: 9, day: 29 }, "T00:30:00Z"), { year: 1448, month: 9, day: 29 }, { year: 1448, month: 9, day: 29 }, { year: 1448, month: 10, day: 1 }, [131, 132, 133, 134, 436]],
              ["9 Dhul-Hijjah pre-Fajr", gIsoAt({ year: 1448, month: 12, day: 9 }, "T00:30:00Z"), { year: 1448, month: 12, day: 9 }, { year: 1448, month: 12, day: 9 }, { year: 1448, month: 12, day: 10 }, [182, 436]],
              ["10 Dhul-Hijjah pre-Fajr", gIsoAt({ year: 1448, month: 12, day: 10 }, "T00:30:00Z"), { year: 1448, month: 12, day: 10 }, { year: 1448, month: 12, day: 10 }, { year: 1448, month: 12, day: 11 }, [181, 436]]
            ];
            for (const [label, now, hijri, dayHijri, nextNightHijri, checkIds] of boundaryCases) {
              buildSlice(now, { hijri, invalidate: true });
              const sched = baghdadTimes(now);
              const civilDow = TzDate.getCivilDate(now, BAGHDAD_TZ).dow;
              const instances = resolveTimedDeedInstancesForDay({
                items: checkIds.map(id => byId.get(id)).filter(Boolean),
                schedule: sched,
                dayHijri,
                nextNightHijri,
                civilDow,
                dayMonthLen: monthLen(dayHijri.year, dayHijri.month),
                nightMonthLen: monthLen(nextNightHijri.year, nextNightHijri.month)
              });
              for (const id of checkIds) {
                const expectedDrawers = new Set(instances.filter(inst => inst.id === id).map(inst => TRIG_TO_DRAWER[inst.triggerKey] || TRIG_TO_DRAWER[String(inst.triggerKey || "").replace(/_\d+$/, "")]).filter(Boolean));
                const actualDrawers = new Set(OBLIG_DRAWERS.filter(stId => (worshipCache.groupedMafatih.get(stId) || []).some(d => d?.rawItem?.id === id)));
                assert(
                  expectedDrawers.size === actualDrawers.size && [...expectedDrawers].every(stId => actualDrawers.has(stId)),
                  `${label} #${id}: drawer set ${JSON.stringify([...actualDrawers])} must match alert-rules active phase drawers ${JSON.stringify([...expectedDrawers])}`
                );
              }
            }
          }

          // Round 49: late-window drawer stability in final 10 minutes before sunset (dhuhr) and midnight (maghrib)
          {
            const summerMid = new Date("2026-06-18T11:00:00Z");
            const summerBase = baghdadTimes(summerMid.toISOString());
            const lateDhuhrNow = new Date(summerBase.pt.sunset.getTime() - 5 * 60000);
            const lateMaghribNow = new Date(summerBase.sunnah.middleOfTheNight.getTime() - 5 * 60000);
            const summerHijri = { year: 1448, month: 1, day: 2 };
            buildSlice(lateDhuhrNow, { hijri: summerHijri });
            const lateDhuhrDrawer = worshipCache.groupedMafatih.get("dhuhr") || [];
            assert(lateDhuhrDrawer.some(d => d?.rawItem?.id === 436) && lateDhuhrDrawer.length >= 15, `Late-window dhuhr drawer (sunset-5m) must retain shared deeds without remapping to asr (got ${lateDhuhrDrawer.length} deeds)`);
            buildSlice(lateMaghribNow, { hijri: summerHijri });
            const lateMaghribDrawer = worshipCache.groupedMafatih.get("maghrib") || [];
            assert(lateMaghribDrawer.some(d => d?.rawItem?.id === 436) && lateMaghribDrawer.length >= 15, `Late-window maghrib drawer (midnight-5m) must retain shared deeds without remapping to isha (got ${lateMaghribDrawer.length} deeds)`);
          }
        }
      }
      state.showAsrFadila = false; state.showIshaOpt = false;
      for (const id of [52, 447]) {
        const item = byId.get(id);
        assert(WorshipSchedule.resolveParentStationId(item, "timed", "fajr", classifyWorshipItem(item), false, false) === "morning_deeds", `Direct fajr resolveParentStationId ID ${id}: expected 'morning_deeds'`);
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
            const hasFajrTrig = Boolean(
              ew && (
                (Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.includes("fajr")) ||
                (Array.isArray(ew.windows) && ew.windows.some(w => w?.prayer_trigger === "fajr"))
              )
            );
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
      withPatched(state, { showShuruq: false, showAsrFadila: false, showIshaOpt: false }, () =>
        withPatched(WorshipSchedule, { lookupDayBucketIds: origLookupDayBucketIds }, () => {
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
        })
      );

      // 24. Unconditional daily-base phase expiry boundaries (Iftar grace, twilight, midnight catchup) & post-midnight Maghrib/Iftar grace
      withMockEnv(
        {
          state: ["calcSettings", "hijri", "coords", "cityTimeZone", "location", "alertPrefs", "timerFilters", "hijriDayBuckets", "calendarSchedule"],
          cleanup: () => coreHooks.invalidateWorshipCache()
        },
        () => {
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
            assert(!stAfterGrace.some(s => s.id === "imsak" || s.id === "iftar"), `Iftar grace (${label}): Sunday evening after grace must NOT prematurely surface Monday fasting before 12:00 AM`);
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
          const prevLocation = state.location;
          const prevBuckets = state.hijriDayBuckets;
          const prevSchedule = state.calendarSchedule;
          {
            applyCityState(CITY_PRESETS.madrid, { withCityTimeZone: true, calcSettings: "default", clearWorshipCache: true });
            state.hijri = null;
            const preFajrProbe = new Date("2026-06-21T01:00:00Z");
            const preFajrBase = PrayerTiming.computePrayerTimes(state.coords, preFajrProbe, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: CITY_PRESETS.madrid.tz });
            const prevEvBase = PrayerTiming.computePrayerTimes(state.coords, PrayerTiming.shiftCalendarDate(preFajrProbe, -1, CITY_PRESETS.madrid.tz), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: CITY_PRESETS.madrid.tz });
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

            // Reykjavik summer solstice post-midnight pre-sunset completionDayKey continuity across 23:55 -> 00:01 -> 00:05 UTC
            {
              applyCityState(CITY_PRESETS.reykjavik, { withCityTimeZone: true, calcSettings: "default" });
              state.hijri = null;
              state.hijriDayBuckets = prevBuckets;
              state.calendarSchedule = prevSchedule;
              const getSnapshot = iso => {
                coreHooks.invalidateWorshipCache();
                const list = buildWorshipStations(new Date(iso));
                return {
                  keys: Object.fromEntries(["imsak", "iftar", "dhuhr", "maghrib", "eve_deeds"].map(id => [id, list.find(s => s.id === id)?.completionDayKey || null])),
                  anytimeDeeds: Array.isArray(worshipCache.anytimeDeeds) ? worshipCache.anytimeDeeds.slice() : []
                };
              };
              const s2355 = getSnapshot("2026-06-22T23:55:00Z");
              const s0001 = getSnapshot("2026-06-23T00:01:00Z");
              const s0005 = getSnapshot("2026-06-23T00:05:00Z");
              const { keys: k2355, anytimeDeeds: anytime2355 } = s2355;
              const { keys: k0001, anytimeDeeds: anytime0001 } = s0001;
              const { keys: k0005, anytimeDeeds: anytime0005 } = s0005;
              for (const id of ["imsak", "iftar", "dhuhr", "maghrib"]) {
                assert(Boolean(k2355[id]) && k0001[id] === k2355[id], `Reykjavik isBeforePrevSunset: ${id} completionDayKey must stay ${k2355[id]} at 00:01Z (got ${k0001[id]})`);
              }
              assert(Boolean(k2355.eve_deeds) && k0001.eve_deeds === k2355.eve_deeds && k0005.eve_deeds === k2355.eve_deeds, `Reykjavik nocturnal eve_deeds completionDayKey must stay ${k2355.eve_deeds} across 23:55Z->00:01Z->00:05Z (got ${k0001.eve_deeds}, ${k0005.eve_deeds})`);
              assert(k0005.iftar === k2355.iftar && k0005.maghrib === k2355.maghrib, `Reykjavik post-sunset twilight: iftar & maghrib completionDayKey must stay ${k2355.iftar} at 00:05Z without flipping (got iftar=${k0005.iftar}, maghrib=${k0005.maghrib})`);
              assert(k0005.dhuhr === k2355.eve_deeds && k0005.dhuhr !== k2355.dhuhr, `Reykjavik post-sunset 00:05Z: dhuhr must advance to next day ${k2355.eve_deeds} (got ${k0005.dhuhr})`);

              assert(anytime2355.length > 0 && anytime0001.length > 0 && anytime0005.length > 0, "Reykjavik solstice: anytimeDeeds must be populated across 23:55Z->00:01Z->00:05Z");
              assert(anytime2355.every(d => d.completionDayKey === k2355.dhuhr), `Reykjavik 23:55Z: all anytimeDeeds must carry completionDayKey ${k2355.dhuhr}`);
              assert(anytime0001.every(d => d.completionDayKey === k2355.dhuhr), `Reykjavik isBeforePrevSunset 00:01Z: all anytimeDeeds must carry previous dayKey ${k2355.dhuhr}`);
              assert(anytime0005.every(d => d.completionDayKey === k0005.dhuhr), `Reykjavik post-sunset 00:05Z: all anytimeDeeds must advance to ${k0005.dhuhr}`);

              const carriedDeed = anytime0001[0];
              const mockProgress = (dk, id) => ({ done: dk === k2355.dhuhr && id === carriedDeed.id });
              const filtered = filterHomeDeedsWithQuery(anytime0001, {
                remainingOnly: true,
                dateKey: k0005.dhuhr,
                getItemProgress: mockProgress
              });
              assert(!filtered.visibleDeeds.some(d => d.id === carriedDeed.id) && filtered.visibleDeeds.length === anytime0001.length - 1, `Reykjavik isBeforePrevSunset: remainingOnly must hide completed carried-over anytime deed ${carriedDeed.id}`);

              const shelfEnv = createMockDocument();
              const shelfBtn = shelfEnv.doc.createElement("button");
              shelfBtn.className = "shelf-deed-btn";
              shelfBtn.dataset.itemId = carriedDeed.id;
              shelfBtn._refs = { deed: carriedDeed };
              const shelfRoot = { querySelectorAll: sel => (sel === ".shelf-deed-btn[data-item-id]" ? [shelfBtn] : []) };
              withMockEnv({ dom: shelfEnv }, () => {
                syncShelfDeedButtonsCompletion(shelfRoot, k0005.dhuhr, mockProgress);
                assert(shelfBtn.classList.contains("is-done"), `syncShelfDeedButtonsCompletion must set .is-done using btn._refs.deed.completionDayKey (${carriedDeed.completionDayKey})`);
                shelfBtn._refs.deed = { ...carriedDeed, completionDayKey: k0005.dhuhr };
                syncShelfDeedButtonsCompletion(shelfRoot, k0005.dhuhr, mockProgress);
                assert(!shelfBtn.classList.contains("is-done"), "syncShelfDeedButtonsCompletion must clear .is-done once deed.completionDayKey advances");
              });
            }

            // Reykjavik post-midnight twilight Day D occasion deed lookup (synthetic sunset->maghrib item on 9 Dhu al-Hijjah)
            applyCityState(CITY_PRESETS.reykjavik, { withCityTimeZone: true, calcSettings: "default" });
            state.hijri = { year: 1447, month: 12, day: 10 };
            const reykTw = new Date("2026-06-23T00:05:00Z");
            const reykAfterMag = new Date(PrayerTiming.computePrayerTimes(state.coords, PrayerTiming.shiftCalendarDate(reykTw, -1, state.cityTimeZone), state.calcSettings, { timeZone: state.cityTimeZone }).pt.maghrib.getTime() + 1);
            const syntheticTwilightId = 999182;
            const syntheticTwilightItem = {
              id: syntheticTwilightId,
              title: "دعاء غروب تجريبي",
              main: "أعمال شهر ذي الحجة",
              type: "أدعية",
              entry_kind: "practice",
              content_status: "complete",
              schedule_mode: "timed",
              schedule_anchor: "ghuroob",
              execution_window: {
                recurrence: "annual",
                hijri_month: 12,
                hijri_day: 9,
                is_eve: false,
                start_anchor: "sunset",
                end_anchor: "maghrib",
                start_offset_mins: 0,
                end_offset_mins: 0
              }
            };
            const patchedBuckets = {
              ...prevBuckets,
              hijri: {
                ...(prevBuckets?.hijri || {}),
                "12-9": { ...(prevBuckets?.hijri?.["12-9"] || { daytime: [], eve_after_sunset: [] }), daytime: [...(prevBuckets?.hijri?.["12-9"]?.daytime || []), syntheticTwilightId] }
              }
            };
            const origLookup = WorshipSchedule.lookupDayBucketIds;
            const capturedTwCalls = [];
            const nextData = [...state.data, syntheticTwilightItem];
            withPatched(state, { data: nextData, dataById: new Map(nextData.map(it => [it.id, it])) }, () =>
              withPatched(WorshipSchedule, { lookupDayBucketIds(...args) { capturedTwCalls.push(args); return origLookup.apply(this, args); } }, () => {
                state.hijriDayBuckets = patchedBuckets; state.calendarSchedule = prevSchedule; coreHooks.invalidateWorshipCache();
                assert(buildWorshipStations(reykTw).some(s => s.rawItem && Number(s.rawItem.id) === syntheticTwilightId), "Reykjavik bucketed twilight: synthetic sunset->maghrib item must be loaded");
                const prevDayCall = capturedTwCalls.find(a => a[1] === 12 && a[2] === 9);
                assert(Boolean(prevDayCall) && prevDayCall[5] === 6 && prevDayCall[6] === 22, "Reykjavik bucketed twilight: lookupDayBucketIds must receive Day D civil date 6-22");
                assert(!buildWorshipStations(reykAfterMag).some(s => s.rawItem && Number(s.rawItem.id) === syntheticTwilightId), "Reykjavik bucketed twilight: synthetic sunset->maghrib item must expire after Maghrib+1ms");
              })
            );
          }
        }
      );
    }
  );

  return validatorResult(
    "dynamic-station-attachment",
    errors,
    "Dhuhr (8 post-prayer + 5 dual-phase), Ghuroob (11 morning-evening), post-sunset Maghrib (8 post-prayer + ID 427), Ghuroob bucket invalidation, and v143 cache lockstep verified"
  );
}


async function validateNormArMemoization(datasets) {
  const { errors, assert, jsonEq } = createAssert();
  const { homeIndex, schedule, buckets } = resolveDatasets(datasets, ["homeIndex", "schedule", "buckets"]);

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

  const coldSnapshot = collectSnapshot(coldItems, () => null);
  const warmSnapshot = collectSnapshot(warmItems, getItemSearchFields);
  jsonEq(coldSnapshot, warmSnapshot, "Cold startup with getItemSearchFields=() => null must produce identical stations, deeds, taqibat, and night-prayer results as precomputed search fields");

  // 3. Verify lazy search-helpers integration reuses getOrComputeItemNormField consistently
  const sampleCold = coldItems[0];
  const sf = computeItemSearchFields(sampleCold);
  assert(sf && sf._normTitle === getOrComputeItemNormField(sampleCold, "_normTitle", "title") && sf._normMain === getOrComputeItemNormField(sampleCold, "_normMain", "main"), "computeItemSearchFields must match getOrComputeItemNormField output for cold-cached items");

  // 4. Static regression checks for deferred mainNorm, _normType caching, and hoisted islamicDayName
  runSourceChecks(assert, [
    {
      file: "assets/js/worship-core.js",
      mustInclude: [
        ["getOrComputeItemNormField", "worship-core.js must fall back to shared getOrComputeItemNormField"],
        ['getItemNormField(raw, "_normType", "type")', "worship-core.js isTaqibatDeed must cache type via _normType"]
      ]
    },
    {
      file: "assets/js/worship-engine.js",
      mustInclude: [
        ['getItemNormField(it, "_normType", "type")', "worship-engine.js classifyWorshipItem must cache type via _normType"]
      ],
      mustMatch: [[/const nightDayName = normArSafe\(DOW_NAMES\[(?:ongoingNightDow|nightDow)\]\);\s*const civilDayName = normArSafe\(DOW_NAMES\[civilDow\]\);[\s\S]{0,1400}for \(let i = 0; i < state\.data\.length/, "buildWorshipStations must hoist nightDayName and civilDayName outside the state.data loop"]]
    },
    { file: "assets/js/search-helpers.js", mustInclude: [["getOrComputeItemNormField", "search-helpers.js must reuse getOrComputeItemNormField"]] }
  ]);
  const weJs = readText("assets/js/worship-engine.js");
  const resolveParentBody = weJs.slice(weJs.indexOf("function resolveParentStationId"), weJs.indexOf("function sortDrawerDeeds"));
  const classifyBody = weJs.slice(weJs.indexOf("function classifyWorshipItem"), weJs.indexOf("function analyzeTimedSpecToggleDeps"));
  assert(Boolean(resolveParentBody), "resolveParentStationId must defer mainNorm until anchorToMap === 'fajr'");
  assert(Boolean(classifyBody), "classifyWorshipItem must defer mainNorm until structuredAnchor and title match fail");
  runSourceChecks(assert, { resolveParentBody, classifyBody }, [
    { file: "resolveParentBody", mustExclude: [["const mainNorm = getItemNormField", "resolveParentStationId must defer mainNorm until anchorToMap === 'fajr'"]] },
    { file: "classifyBody", mustExclude: [["const mainNorm = getItemNormField", "classifyWorshipItem must defer mainNorm until structuredAnchor and title match fail"]] }
  ]);

  // 5. Regression: refreshWorshipProgressUI shares getMemoizedFilteredSchedule so standalone timed deeds stay counted in renderDailySummary
  {
    const timesJs = readText("assets/js/pages/times.js");
    const tiJs = readText("assets/js/pages/times-interactions.js");
    const ctxStart = timesJs.indexOf("function getTimesInteractionsCtx()");
    const ctxEnd = timesJs.indexOf("function openStationModal(", ctxStart);
    const ctxBody = ctxStart >= 0 && ctxEnd > ctxStart ? timesJs.slice(ctxStart, ctxEnd) : "";
    const refreshStart = tiJs.indexOf("export function refreshWorshipProgressUI(");
    const refreshEnd = tiJs.indexOf("const stationMap = new Map(", refreshStart);
    const refreshBody = refreshStart >= 0 && refreshEnd > refreshStart ? tiJs.slice(refreshStart, refreshEnd) : "";
    runSourceChecks(assert, { ctxBody, refreshBody }, [
      {
        file: "ctxBody",
        mustInclude: [
          ["getMemoizedFilteredSchedule", "getTimesInteractionsCtx must expose getMemoizedFilteredSchedule"],
          ["getCoreStations", "getTimesInteractionsCtx must keep getCoreStations for hero clock and alert rescheduling"]
        ],
        mustExclude: [["getRawAnytimeDeeds", "getTimesInteractionsCtx must remove unused getRawAnytimeDeeds"]]
      },
      {
        file: "refreshBody",
        mustInclude: [
          ["getMemoizedFilteredSchedule().filtered.coreStations", "refreshWorshipProgressUI must read activeCoreStations from getMemoizedFilteredSchedule().filtered.coreStations"],
          ["worshipCache.standaloneTimedDeeds", "refreshWorshipProgressUI fallback must combine worshipCache.standaloneTimedDeeds"]
        ]
      }
    ]);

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

    // 6. Regression: top-bar daily summary counts ONLY obligatory stations (5 prayers + obligatory Ramadan fasting) and excludes all recommended stations
    const obligatoryIds = defRes.expectedCombined.filter(WorshipSchedule.isObligatoryStation).map(s => s.id);
    assert(obligatoryIds.length === 5 && obligatoryIds.join(",") === "subh,dhuhr,asr,maghrib,isha", `Non-Ramadan obligatory stations must be strictly the 5 obligatory prayers (got ${JSON.stringify(obligatoryIds)})`);
    assert(WorshipSchedule.isObligatoryStation({ id: "imsak", category: "fasting", fastingType: "obligatory" }) === true && WorshipSchedule.isObligatoryStation({ id: "iftar", category: "fasting", fastingType: "obligatory" }) === true, "Obligatory Ramadan fasting stations (imsak/iftar) must be classified as obligatory");
    for (const nonObl of [
      { id: "imsak", category: "fasting", fastingType: "recommended" },
      { id: "iftar", category: "fasting", fastingType: "recommended" },
      { id: "nafila_fajr", category: "deed" },
      { id: "ghufayla", category: "deed" },
      { id: "watira", category: "deed" },
      { id: "layl", category: "deed" },
      { id: "shuruq", category: "deed" },
      { id: "morning_deeds", category: "deed" },
      { id: "ghuroob", category: "deed" },
      { id: "eve_deeds", category: "deed" },
      { id: "sahar", category: "deed" },
      { id: "m-503", isStandaloneTimed: true },
      { id: "m-449", isStandaloneTimed: true },
      null
    ]) {
      assert(WorshipSchedule.isObligatoryStation(nonObl) === false, `Recommended/optional station must NOT be classified as obligatory: ${JSON.stringify(nonObl)}`);
    }
    const timesSectionsJs = readText("assets/js/pages/times-sections.js");
    assert(timesSectionsJs.includes("stations.filter(WorshipSchedule.isObligatoryStation)"), "renderDailySummary in times-sections.js must filter stations via WorshipSchedule.isObligatoryStation");
  }

  return validatorResult("normar-memoization", errors, `WeakMap normAr cache, in-place mutation invalidation, cold/warm parity across ${homeIndex.length} home items, and deferred mainNorm verified`);
}

async function validateNightDeedsAndDayBoundaries(ds) {
  const { errors, assert } = createAssert();
  const { full, byId, buckets } = ds;
  const BEDTIME_UNTIMED_IDS = [444, 558, 559, 560, 561, 562, 672, 674, 675, 696];
  const DUAL_MORNING_GHUROOB_IDS = [9, 52, 447, 448, 554, 556, 557];

  await withCatalogEnv(
    ds,
    {
      dataById: byId,
      stateOverrides: { hijriOffset: 0, showShuruq: false, showAsrFadila: true, showIshaOpt: true },
      stateKeys: ["hijri", "activeTab", "activeModal", "coords", "location"]
    },
    async () => {

    // 1. Ordinary night (7 Safar 1448): bedtime/sleep duas stay in anytimeDeeds («أعمال ومناسبات اليوم»),
    //    NEVER in eve_deeds; empty eve_deeds is hidden by filterWorshipSchedule.
    const ordNight = new Date("2026-07-21T17:30:00Z"); // 20:30 Baghdad
    const ordSlice = buildSlice(ordNight, { hijri: { year: 1448, month: 2, day: 7 }, invalidate: true });
    const ordEve = ordSlice.grouped.get("eve_deeds") || [];
    const ordEveIds = ordEve.map(d => d?.rawItem?.id);
    const ordAnytimeIds = ordSlice.anytime.map(d => d?.rawItem?.id);
    assert(ordEve.length === 0, `Bedtime/untimed regression: ordinary night eve_deeds must have 0 deeds (got ${ordEve.length}: ${JSON.stringify(ordEveIds)})`);
    for (const id of BEDTIME_UNTIMED_IDS) {
      assert(!ordEveIds.includes(id), `Bedtime/untimed regression: ID ${id} must NOT appear in eve_deeds`);
      assert(ordAnytimeIds.includes(id), `Bedtime/untimed regression: ID ${id} must stay in anytimeDeeds («أعمال ومناسبات اليوم»)`);
    }
    const ordFiltered = WorshipSchedule.filterWorshipSchedule(ordSlice.core, ordSlice.grouped, ordSlice.anytime, WorshipSchedule.DEFAULT_TIMER_FILTERS);
    assert(!ordFiltered.coreStations.some(s => s && s.id === "eve_deeds"), "Empty eve_deeds station must be hidden on ordinary nights");

    // 2. Dual morning + evening/night repetition: deeds prescribed for both morning and evening/night
    //    must attach to BOTH their morning station AND their evening/night station with distinct timestamps.
    const daytimeMorning = new Date("2026-07-21T07:00:00Z"); // 10:00 Baghdad
    const daySlice = buildSlice(daytimeMorning, { hijri: { year: 1448, month: 2, day: 7 }, invalidate: true });
    const morningIds = (daySlice.grouped.get("morning_deeds") || []).map(d => d?.rawItem?.id);
    const ghuroobIds = (daySlice.grouped.get("ghuroob") || []).map(d => d?.rawItem?.id);
    const subhIds = (daySlice.grouped.get("subh") || []).map(d => d?.rawItem?.id);
    const maghribIds = (daySlice.grouped.get("maghrib") || []).map(d => d?.rawItem?.id);
    for (const id of DUAL_MORNING_GHUROOB_IDS) {
      assert(morningIds.includes(id) && ghuroobIds.includes(id), `Dual morning+evening repetition: ID ${id} must appear in both morning_deeds and ghuroob drawers`);
      const mDeed = (daySlice.grouped.get("morning_deeds") || []).find(d => d?.rawItem?.id === id);
      const gDeed = (daySlice.grouped.get("ghuroob") || []).find(d => d?.rawItem?.id === id);
      assert(mDeed && gDeed && mDeed.time && gDeed.time && mDeed.time.getTime() !== gDeed.time.getTime(), `Dual morning+evening repetition: ID ${id} must have distinct morning and evening timestamps`);
    }
    assert(morningIds.includes(552) && maghribIds.includes(552), "Dual morning+evening repetition: ID 552 must appear in both morning_deeds and maghrib drawers");
    const maghrib552 = (daySlice.grouped.get("maghrib") || []).find(d => d?.rawItem?.id === 552);
    assert(maghrib552 && WorshipSchedule.getDeedPrayerPhase(maghrib552) === "after", `ID 552 in maghrib drawer must classify as after-prayer (got ${maghrib552 ? WorshipSchedule.getDeedPrayerPhase(maghrib552) : "missing"})`);
    for (const pId of ["subh", "dhuhr", "asr", "maghrib", "isha"]) {
      const pList = daySlice.grouped.get(pId) || [];
      const q638 = pList.find(d => d?.rawItem?.id === 638);
      assert(Boolean(q638) && WorshipSchedule.getDeedPrayerPhase(q638) === "during", `ID 638 (qunut) must appear in ${pId} drawer with trigger_position='during'`);
    }
    assert(subhIds.includes(429) && maghribIds.includes(429), "Dual morning+evening repetition: ID 429 must appear in both subh and maghrib drawers");
    const dayAnytimeIds = daySlice.anytime.map(d => d?.rawItem?.id);
    for (const id of BEDTIME_UNTIMED_IDS) {
      assert(dayAnytimeIds.includes(id), `Bedtime/untimed regression: daytime anytimeDeeds missing ID ${id}`);
    }

    // 2b. Annual daytime post-Fajr & pre-Maghrib deed ID 182 (1-8 Dhu al-Hijjah subh+ghuroob; 9 Dhu al-Hijjah Arafah subh-only)
    const dhulHijjahDay = new Date("2026-05-20T07:00:00Z"); // 10:00 Baghdad
    const dhSlice = buildSlice(dhulHijjahDay, { hijri: { year: 1447, month: 12, day: 3 }, invalidate: true });
    const dhSubhIds = (dhSlice.grouped.get("subh") || []).map(d => d?.rawItem?.id);
    const dhGhuroobIds = (dhSlice.grouped.get("ghuroob") || []).map(d => d?.rawItem?.id);
    const dhMaghribIds = (dhSlice.grouped.get("maghrib") || []).map(d => d?.rawItem?.id);
    assert(dhSubhIds.includes(182) && dhGhuroobIds.includes(182) && !dhMaghribIds.includes(182), "Daytime annual ID 182 must appear in subh and ghuroob (not maghrib) drawers on 3 Dhu al-Hijjah");
    {
      const item182 = full.find(x => x.id === 182);
      const day8Date = new Date("2027-05-15T07:00:00Z"); // 10:00 Baghdad = 8 Dhu al-Hijjah 1448
      const day9Date = new Date("2027-05-16T07:00:00Z"); // 10:00 Baghdad = 9 Dhu al-Hijjah 1448 (Arafah)
      const day8Slice = buildSlice(day8Date, { hijri: { year: 1448, month: 12, day: 8 }, invalidate: true });
      const day9Slice = buildSlice(day9Date, { hijri: { year: 1448, month: 12, day: 9 }, invalidate: true });
      assert((day8Slice.grouped.get("subh") || []).some(d => d?.rawItem?.id === 182) && (day8Slice.grouped.get("ghuroob") || []).some(d => d?.rawItem?.id === 182), "8 Dhu al-Hijjah 1448: ID 182 must appear in both subh and ghuroob drawers");
      assert(!(day8Slice.grouped.get("maghrib") || []).some(d => d?.rawItem?.id === 182), "8 Dhu al-Hijjah 1448: ID 182 must NOT appear in maghrib drawer");
      assert((day9Slice.grouped.get("subh") || []).some(d => d?.rawItem?.id === 182), "9 Dhu al-Hijjah 1448 (Arafah): ID 182 must appear in subh drawer");
      assert(!(day9Slice.grouped.get("maghrib") || []).some(d => d?.rawItem?.id === 182) && !(day9Slice.grouped.get("ghuroob") || []).some(d => d?.rawItem?.id === 182), "9 Dhu al-Hijjah 1448 (Arafah): ID 182 must NOT appear in maghrib or ghuroob drawers");
      const day8Alerts = resolveTimedDeedInstancesForDay({
        items: [item182],
        schedule: baghdadTimes(day8Date),
        dayHijri: { year: 1448, month: 12, day: 8 },
        nextNightHijri: { year: 1448, month: 12, day: 9 },
        civilDow: TzDate.getCivilDate(day8Date, BAGHDAD_TZ).dow,
        dayMonthLen: monthLen(1448, 12),
        nightMonthLen: monthLen(1448, 12)
      });
      const day8Keys = day8Alerts.map(a => a.triggerKey).sort();
      assert(day8Keys.length === 2 && day8Keys[0] === "fajr_0" && day8Keys[1] === "sunset_1" && day8Alerts.every(a => a.isNight === false), `8 Dhu al-Hijjah 1448: ID 182 alerts must be daytime ['fajr_0','sunset_1'] (got ${JSON.stringify(day8Alerts.map(a => ({ k: a.triggerKey, n: a.isNight })))})`);
      const day9Alerts = resolveTimedDeedInstancesForDay({
        items: [item182],
        schedule: baghdadTimes(day9Date),
        dayHijri: { year: 1448, month: 12, day: 9 },
        nextNightHijri: { year: 1448, month: 12, day: 10 },
        civilDow: TzDate.getCivilDate(day9Date, BAGHDAD_TZ).dow,
        dayMonthLen: monthLen(1448, 12),
        nightMonthLen: monthLen(1448, 12)
      });
      const day9Keys = day9Alerts.map(a => a.triggerKey);
      assert(day9Keys.length === 1 && day9Keys[0] === "fajr_0" && day9Alerts[0].isNight === false, `9 Dhu al-Hijjah 1448 (Arafah): ID 182 must emit daytime fajr_0 alert only with zero maghrib/sunset_1 alerts (got ${JSON.stringify(day9Keys)})`);
    }

    // 3. Rajab night (2026-12-27 19:00 Baghdad = 19 Rajab 1448 night): genuine nocturnal deeds (96, 103, 105)
    //    in eve_deeds, with bedtime deeds absent from eve_deeds and present in anytimeDeeds.
    const rajabNight = new Date("2026-12-27T16:00:00Z"); // 19:00 Baghdad (post-Maghrib)
    const rajabSlice = buildSlice(rajabNight, { hijri: null, invalidate: true });
    const rajabEve = rajabSlice.grouped.get("eve_deeds") || [];
    const rajabEveIds = rajabEve.map(d => d?.rawItem?.id);
    assert(rajabEve.length >= 3, `Night-deeds regression: Rajab night eve_deeds must have >= 3 genuine nocturnal deeds (got ${rajabEve.length})`);
    for (const id of [96, 103, 105]) {
      assert(rajabEveIds.includes(id), `Night-deeds regression: Rajab night eve_deeds missing ID ${id}`);
    }
    for (const id of BEDTIME_UNTIMED_IDS) {
      assert(!rajabEveIds.includes(id), `Bedtime/untimed regression: Rajab night eve_deeds must NOT include bedtime ID ${id}`);
    }
    const rajabFiltered = WorshipSchedule.filterWorshipSchedule(rajabSlice.core, rajabSlice.grouped, rajabSlice.anytime, WorshipSchedule.DEFAULT_TIMER_FILTERS);
    assert(rajabFiltered.coreStations.some(s => s && s.id === "eve_deeds"), "Non-empty eve_deeds station must be visible on Rajab night");

    // 4. Laylat al-Jumu'ah in Rajab (Thursday 2026-12-24 19:00 Baghdad = 16 Rajab night): weekly -> monthly
    const jumuahRajabNight = new Date("2026-12-24T16:00:00Z");
    const jumuahSlice = buildSlice(jumuahRajabNight, { hijri: null, invalidate: true });
    const jumuahEve = WorshipSchedule.sortDrawerDeeds(jumuahRajabNight, jumuahSlice.grouped.get("eve_deeds") || []);
    const jumuahEveIds = jumuahEve.map(d => d?.rawItem?.id);
    assert(jumuahEve.length >= 7, `Night-deeds regression: Laylat al-Jumu'ah in Rajab must have >= 7 deeds (got ${jumuahEve.length})`);
    for (const weeklyId of [18, 51, 499, 501]) {
      assert(jumuahEveIds.includes(weeklyId), `Night-deeds regression: Laylat al-Jumu'ah missing weekly night ID ${weeklyId}`);
    }
    const minMonthIdx = Math.min(...[96, 103, 105].map(id => jumuahEveIds.indexOf(id)));
    const maxWeeklyIdx = Math.max(...[18, 51, 499, 501].map(id => jumuahEveIds.indexOf(id)));
    assert(maxWeeklyIdx < minMonthIdx, `Night-deeds sorting: expected weekly (${maxWeeklyIdx}) < monthly (${minMonthIdx})`);

    // 5. Strict day-boundary separation: post-Maghrib (19:00) vs post-midnight (00:05 AM)
    const islamicAt1900 = computeAutoHijriDate(rajabNight);
    const civilAt1900 = resolveCivilHijriDate(rajabNight);
    assert(islamicAt1900.month === 7 && islamicAt1900.day === 19, `Day-boundary: Hijri date at 19:00 must roll at sunset to 19 Rajab (got ${islamicAt1900.month}-${islamicAt1900.day})`);
    assert(civilAt1900.month === 7 && civilAt1900.day === 18, `Day-boundary: civil worship day at 19:00 must stay on 18 Rajab until 12:00 AM (got ${civilAt1900.month}-${civilAt1900.day})`);
    assert(getIslamicDayKey(rajabNight) === "1448-07-19" && getCivilWorshipDayKey(rajabNight) === "1448-07-18", "Day-boundary: getIslamicDayKey and getCivilWorshipDayKey must diverge strictly between sunset and 12:00 AM");
    for (const endedId of ["subh", "dhuhr", "asr", "ghuroob"]) {
      const st = getStationById(rajabSlice.core, endedId);
      assert(st && TzDate.getCivilDateKey(st.time, BAGHDAD_TZ) === "2026-12-27" && st.endTime < rajabNight, `Day-boundary: ${endedId} at 19:00 must remain ended on 2026-12-27 (not flip to tomorrow)`);
    }
    for (const activeId of ["maghrib", "isha"]) {
      const st = getStationById(rajabSlice.core, activeId);
      assert(st && TzDate.getCivilDateKey(st.time, BAGHDAD_TZ) === "2026-12-27", `Day-boundary: ${activeId} at 19:00 must remain on 2026-12-27`);
    }
    const eveCore1900 = getStationById(rajabSlice.core, "eve_deeds");
    assert(eveCore1900 && rajabNight >= eveCore1900.time && rajabNight <= eveCore1900.endTime, "Day-boundary: eve_deeds must be active at 19:00");

    const afterMidnight = new Date("2026-12-27T21:05:00Z"); // 00:05 Baghdad on 2026-12-28
    const civilAt0005 = resolveCivilHijriDate(afterMidnight);
    assert(civilAt0005.month === 7 && civilAt0005.day === 19 && getCivilWorshipDayKey(afterMidnight) === "1448-07-19", "Day-boundary: civil worship day must roll over at 12:00 AM to 19 Rajab");
    const midnightSlice = buildSlice(afterMidnight, { hijri: null, invalidate: true });
    for (const nextId of ["subh", "dhuhr", "asr", "maghrib", "isha"]) {
      const st = getStationById(midnightSlice.core, nextId);
      assert(st && TzDate.getCivilDateKey(st.time, BAGHDAD_TZ) === "2026-12-28" && st.time > afterMidnight, `Day-boundary: ${nextId} at 00:05 AM must roll to 2026-12-28 upcoming`);
    }
    const eveCore0005 = getStationById(midnightSlice.core, "eve_deeds");
    assert(eveCore0005 && afterMidnight >= eveCore0005.time && afterMidnight <= eveCore0005.endTime, "Day-boundary: eve_deeds must stay active past 12:00 AM until Fajr");

    // 5b. Post-sunset (19:00) and post-midnight (00:05) station modal dateKey unification
    {
      const { doc: modalDoc } = createMockDocument({
        page: "times",
        elements: ["dlgModal", "dlgTitle", "dlgBody", "dlgCompleteAllBtn", "dlgSourceBtn", "dlgSourcePopover", "dlgCloseBtn", "dlgFooter"]
      });
      const RealDate = globalThis.Date;
      let frozenNowMs = rajabNight.getTime();
      class FrozenDate extends RealDate {
        constructor(...args) { super(...(args.length ? args : [frozenNowMs])); }
        static now() { return frozenNowMs; }
      }
      await withMockEnv({ globals: { document: modalDoc, Date: FrozenDate } }, async () => {
        state.hijri = computeAutoHijriDate(rajabNight);
        const mag1900 = getStationById(rajabSlice.core, "maghrib");
        await openStationModal(mag1900, { triggerEl: null });
        assert(state.activeModal?.dateKey === "1448-07-18", `Modal dateKey at 19:00 maghrib must equal civil key 1448-07-18 (got ${state.activeModal?.dateKey})`);
        await openStationModal(eveCore1900, { triggerEl: null });
        assert(state.activeModal?.dateKey === "1448-07-19", `Modal dateKey at 19:00 eve_deeds must equal continuous Islamic night key 1448-07-19 (got ${state.activeModal?.dateKey})`);

        frozenNowMs = afterMidnight.getTime();
        state.hijri = computeAutoHijriDate(afterMidnight);
        const subh0005 = getStationById(midnightSlice.core, "subh");
        await openStationModal(subh0005, { triggerEl: null });
        assert(state.activeModal?.dateKey === "1448-07-19", `Modal dateKey at 00:05 subh must equal civil key 1448-07-19 (got ${state.activeModal?.dateKey})`);
        await openStationModal(eveCore0005, { triggerEl: null });
        assert(state.activeModal?.dateKey === "1448-07-19", `Modal dateKey at 00:05 eve_deeds must equal continuous Islamic night key 1448-07-19 (got ${state.activeModal?.dateKey})`);
      });

      // Round 63: Baghdad Nisf Sha'ban Eve midnight continuity (2026-02-02 22:00 -> 2026-02-03 00:15 -> 2026-02-03 22:00)
      {
        const baghdadOpts = { coords: { ...BAGHDAD_COORDS }, location: { name: "بغداد", label: "بغداد", tz: BAGHDAD_TZ, source: "manual" }, hijriOffset: 0, autoHijri: true, invalidate: true };
        const s2200 = buildSlice(new Date("2026-02-02T19:00:00Z"), baghdadOpts);
        const eve2200 = s2200.core.find(s => s.id === "eve_deeds");
        const m51At2200 = (s2200.grouped.get("eve_deeds") || []).find(d => d.id === "m-51");
        assert(Boolean(eve2200?.completionDayKey && m51At2200?.completionDayKey === eve2200.completionDayKey), "Baghdad 22:00 eve_deeds and m-51 must share nocturnal completionDayKey");

        const s0015 = buildSlice(new Date("2026-02-02T21:15:00Z"), { autoHijri: true, invalidate: true });
        const eve0015 = s0015.core.find(s => s.id === "eve_deeds");
        const m51At0015 = (s0015.grouped.get("eve_deeds") || []).find(d => d.id === "m-51");
        const layl0015 = s0015.core.find(s => s.id === "layl");
        assert(eve0015?.completionDayKey === eve2200.completionDayKey, `Baghdad 00:15 eve_deeds must keep 22:00 night key ${eve2200.completionDayKey} (got ${eve0015?.completionDayKey})`);
        assert(m51At0015?.completionDayKey === eve2200.completionDayKey, `Baghdad 00:15 m-51 must keep 22:00 night key ${eve2200.completionDayKey} (got ${m51At0015?.completionDayKey})`);
        assert(layl0015?.completionDayKey === eve2200.completionDayKey, `Baghdad 00:15 layl must share continuous night key ${eve2200.completionDayKey} (got ${layl0015?.completionDayKey})`);

        const sNext = buildSlice(new Date("2026-02-03T19:00:00Z"), { autoHijri: true, invalidate: true });
        const eveNext2200 = sNext.core.find(s => s.id === "eve_deeds");
        const laylNext2200 = sNext.core.find(s => s.id === "layl");
        assert(eveNext2200?.completionDayKey !== eve0015.completionDayKey && laylNext2200?.completionDayKey !== layl0015.completionDayKey, "Baghdad next-night 22:00 must advance nocturnal completionDayKey so 00:15 completions do not leak");
      }

      // Round 74 & 76: Baghdad post-midnight isolation (after legal midnight) vs high-lat pre-legal-midnight retention
      {
        const baghdadOpts = { coords: { ...BAGHDAD_COORDS }, location: { name: "بغداد", label: "بغداد", tz: BAGHDAD_TZ, source: "manual" }, hijriOffset: 0, autoHijri: true, invalidate: true };
        for (const [label, t2200, t0015, eveOnlyIds, multiDayIds, drawerId] of [
          ["1 Ramadan Eve (IDs 150 & 131)", new Date("2027-02-07T19:00:00Z"), new Date("2027-02-07T21:15:00Z"), [150], [131], "maghrib"],
          ["1st Friday Eve of Rajab / Laylat al-Ragha'ib (IDs 106 & 104)", new Date("2026-12-10T19:00:00Z"), new Date("2026-12-10T21:15:00Z"), [106], [104], "maghrib"],
          ["1 Dhu al-Hijjah Eve (ID 181)", new Date("2027-05-07T19:00:00Z"), new Date("2027-05-07T21:15:00Z"), [181], [], "maghrib"]
        ]) {
          const sl2200 = buildSlice(t2200, baghdadOpts);
          const nightKey2200 = getIslamicDayKey(t2200), civilKey2200 = getCivilWorshipDayKey(t2200);
          assert(nightKey2200 !== civilKey2200, `${label}: 22:00 nightDayKey (${nightKey2200}) must differ from civilDayKey (${civilKey2200})`);
          const drawer2200 = sl2200.grouped.get(drawerId) || [];

          const sl0015 = buildSlice(t0015, { autoHijri: true, invalidate: true });
          const nightKey0015 = getIslamicDayKey(t0015);
          assert(nightKey0015 === nightKey2200, `${label}: 00:15 nightDayKey (${nightKey0015}) must match 22:00 nightDayKey (${nightKey2200})`);
          const drawer0015 = sl0015.grouped.get(drawerId) || [];

          for (const id of [...eveOnlyIds, ...multiDayIds]) {
            const d2200 = drawer2200.find(d => d?.rawItem?.id === id);
            assert(Boolean(d2200) && d2200.completionDayKey === nightKey2200, `${label}: 22:00 attached eve deed #${id} must use nightDayKey ${nightKey2200} (got ${d2200?.completionDayKey})`);
          }
          for (const id of eveOnlyIds) {
            const d0015 = drawer0015.find(d => d?.rawItem?.id === id);
            assert(!d0015, `${label}: 00:15 after legal midnight must exclude ended evening-only deed #${id} from upcoming ${drawerId} drawer`);
          }
          for (const id of multiDayIds) {
            const d0015 = drawer0015.find(d => d?.rawItem?.id === id);
            assert(Boolean(d0015) && d0015.time > t0015, `${label}: 00:15 after legal midnight must keep multi-day deed #${id} on upcoming ${drawerId} timestamp`);
          }
        }
        // High-latitude before-legal-midnight retention & cache invalidation across legal midnight (Madrid summer 1 Dhu al-Hijjah eve)
        withMockEnv(
          {
            state: { coords: { lat: 40.4168, lng: -3.7038 }, location: { name: "مدريد", label: "مدريد", tz: "Europe/Madrid", source: "manual" }, hijriOffset: 0 },
            cleanup: invalidateWorshipCache
          },
          () => {
            const tBeforeMid = new Date("2026-06-18T22:15:00Z"); // 00:15 Madrid (before legal midnight ~01:28)
            const tAfterMid = new Date("2026-06-18T23:45:00Z");  // 01:45 Madrid (after legal midnight ~01:28)
            const slBefore = buildSlice(tBeforeMid, { hijri: { year: 1448, month: 12, day: 1 }, invalidate: true });
            const keyBefore = getWorshipCacheKey(tBeforeMid);
            const keyAfter = getWorshipCacheKey(tAfterMid);
            assert(keyBefore !== keyAfter, "getWorshipCacheKey must invalidate across legal midnight when isOngoingEveningBeforeLegalMidnight flips");
            assert((slBefore.grouped.get("maghrib") || []).some(d => d?.rawItem?.id === 181), "Madrid 00:15 (before legal midnight) must retain ongoing-night #181 in active maghrib drawer");
            const slAfter = buildSlice(tAfterMid, { hijri: { year: 1448, month: 12, day: 10 }, invalidate: true });
            assert(!(slAfter.grouped.get("maghrib") || []).some(d => d?.rawItem?.id === 181), "Madrid 01:45 (after legal midnight on 10 Dhul-Hijjah) must exclude expired #181 from upcoming maghrib drawer");
          }
        );
      }

      // Round 63: Madrid summer ongoing evening prayer past 00:00 (2026-06-18 22:30 -> 2026-06-19 00:15 -> 2026-06-19 22:30)
      withMockEnv(
        {
          state: { coords: { lat: 40.4168, lng: -3.7038 }, location: { name: "مدريد", label: "مدريد", tz: "Europe/Madrid", source: "manual" }, hijriOffset: 0 },
          cleanup: invalidateWorshipCache
        },
        () => {
          const isha2230 = buildSlice(new Date("2026-06-18T20:30:00Z"), { autoHijri: true, invalidate: true }).core.find(s => s.id === "isha");
          const sl0015 = buildSlice(new Date("2026-06-18T22:15:00Z"), { autoHijri: true, invalidate: true });
          const isha0015 = sl0015.core.find(s => s.id === "isha");
          const maghrib0015 = sl0015.core.find(s => s.id === "maghrib");
          assert(Boolean(isha2230?.completionDayKey) && isha0015?.completionDayKey === isha2230.completionDayKey, `Madrid 00:15 carried-over isha must retain 22:30 key ${isha2230?.completionDayKey} (got ${isha0015?.completionDayKey})`);
          assert(maghrib0015?.completionDayKey === isha2230.completionDayKey, `Madrid 00:15 carried-over maghrib must retain previous civil key ${isha2230?.completionDayKey} (got ${maghrib0015?.completionDayKey})`);
          const ishaNext2230 = buildSlice(new Date("2026-06-19T20:30:00Z"), { autoHijri: true, invalidate: true }).core.find(s => s.id === "isha");
          assert(ishaNext2230?.completionDayKey !== isha0015.completionDayKey, `Madrid next evening 22:30 isha must advance key beyond ${isha0015?.completionDayKey} (got ${ishaNext2230?.completionDayKey})`);
        }
      );
    }

    // 6. Civil-midnight cache bounds, DST midnight boundaries, and unified rollover coordinator
    {
      const preMidnight = new Date("2026-12-28T20:55:00Z"); // 23:55 Asia/Baghdad
      const postMidnight = new Date("2026-12-28T21:00:05Z"); // 00:00:05 Asia/Baghdad
      const { currentMidnight, nextMidnight } = TzDate.getCivilMidnightBoundaries(preMidnight, BAGHDAD_TZ);
      assert(currentMidnight.toISOString() === "2026-12-27T21:00:00.000Z", `Baghdad currentMidnight expected 2026-12-27T21:00:00.000Z (got ${currentMidnight.toISOString()})`);
      assert(nextMidnight.toISOString() === "2026-12-28T21:00:00.000Z", `Baghdad nextMidnight expected 2026-12-28T21:00:00.000Z (got ${nextMidnight.toISOString()})`);

      state.hijri = computeAutoHijriDate(preMidnight);
      invalidateWorshipCache();
      buildWorshipStations(preMidnight);
      assert(Number.isFinite(worshipCache.nextTransitionMs) && worshipCache.nextTransitionMs <= nextMidnight.getTime(), `Pre-midnight worshipCache.nextTransitionMs must cap at 12:00 AM local (${nextMidnight.toISOString()}), got ${new Date(worshipCache.nextTransitionMs).toISOString()}`);
      assert(!isWorshipCacheValid(postMidnight), "worshipCache must be invalid at 00:00:05 local time");

      // DST civil-midnight boundary safety across spring-forward, fall-back, midnight-DST zones, and post-2035 Intl fallback
      for (const [tz, iso, expectedCurrKey, expectedNextKey] of [
        ["America/New_York", "2026-03-08T04:55:00Z", "2026-03-07", "2026-03-08"],
        ["America/New_York", "2026-03-08T05:05:00Z", "2026-03-08", "2026-03-09"],
        ["America/New_York", "2026-11-01T04:05:00Z", "2026-11-01", "2026-11-02"],
        ["Europe/London", "2026-03-29T00:30:00Z", "2026-03-29", "2026-03-30"],
        // Western-hemisphere midnight DST spring-forward (eve 23:05 & spring-forward day itself)
        ["America/Havana", "2026-03-08T04:05:00Z", "2026-03-07", "2026-03-08"],
        ["America/Havana", "2026-03-08T05:05:00Z", "2026-03-08", "2026-03-09"],
        ["America/Santiago", "2026-09-06T03:05:00Z", "2026-09-05", "2026-09-06"],
        ["America/Santiago", "2026-09-06T04:05:00Z", "2026-09-06", "2026-09-07"],
        ["Atlantic/Azores", "2026-03-29T00:05:00Z", "2026-03-28", "2026-03-29"],
        ["Atlantic/Azores", "2026-03-29T01:05:00Z", "2026-03-29", "2026-03-30"],
        // Fall-back transitions
        ["America/Santiago", "2026-04-05T03:05:00Z", "2026-04-04", "2026-04-05"],
        ["America/Santiago", "2026-04-05T04:05:00Z", "2026-04-05", "2026-04-06"],
        ["America/Havana", "2026-11-01T04:05:00Z", "2026-11-01", "2026-11-02"],
        // Post-2035 Intl fallback path (outside 2024-2035 TZ_RULE_TABLE)
        ["America/Havana", "2036-03-09T04:05:00Z", "2036-03-08", "2036-03-09"],
        ["America/Havana", "2036-03-09T05:05:00Z", "2036-03-09", "2036-03-10"],
        ["America/Santiago", "2036-09-07T03:05:00Z", "2036-09-06", "2036-09-07"],
        ["Atlantic/Azores", "2036-03-30T00:05:00Z", "2036-03-29", "2036-03-30"]
      ]) {
        const ref = new Date(iso);
        const bounds = TzDate.getCivilMidnightBoundaries(ref, tz);
        const directCurr = TzDate.civilDateToZonedMidnight(TzDate.getCivilDate(ref, tz), tz);
        const directNext = TzDate.civilDateToZonedMidnight(TzDate.shiftCivilDate(ref, 1, tz), tz);
        assert(TzDate.isValidDateObj(bounds.currentMidnight) && TzDate.getCivilDateKey(bounds.currentMidnight, tz) === expectedCurrKey && directCurr.getTime() === bounds.currentMidnight.getTime() && TzDate.isValidDateObj(bounds.nextMidnight) && bounds.nextMidnight.getTime() > ref.getTime() && TzDate.getCivilDateKey(bounds.nextMidnight, tz) === expectedNextKey && directNext.getTime() === bounds.nextMidnight.getTime() && directNext.getTime() > ref.getTime(), `DST civil midnight for ${tz} at ${iso} must land on curr=${expectedCurrKey} & strictly future next=${expectedNextKey} (got curr=${bounds.currentMidnight?.toISOString()}/${TzDate.getCivilDateKey(bounds.currentMidnight, tz)}, next=${bounds.nextMidnight?.toISOString()}/${TzDate.getCivilDateKey(bounds.nextMidnight, tz)})`);
      }

      // Unified rollover coordinator: schedules earlier of sunset/midnight and triggers Tracker & Home refresh at 12:00 AM
      let trackerRenders = 0;
      let timesRenders = 0;
      withMockEnv(
        {
          timers: true,
          lazyHooks: { renderTrackerTab: () => { trackerRenders++; } },
          coreHooks: { renderWorshipTimes: () => { timesRenders++; } }
        },
        ({ timers }) => {
          state.activeTab = "tracker";
          state.hijri = computeAutoHijriDate(preMidnight);
          syncHijriRollover(preMidnight);
          trackerRenders = 0;
          timesRenders = 0;
          timers.reset();
          scheduleNextSunsetRollover(preMidnight);
          const scheduledDelay = [...timers.timers.values()].at(-1)?.ms ?? null;
          assert(scheduledDelay !== null && scheduledDelay <= 6 * 60000, `scheduleNextSunsetRollover at 23:55 must target 12:00 AM (~5m), got ${scheduledDelay}ms`);
          const rolledTracker = syncHijriRollover(postMidnight);
          assert(rolledTracker === true && trackerRenders === 1, `syncHijriRollover at 00:00:05 on Tracker must roll over and renderTrackerTab (rolled=${rolledTracker}, renders=${trackerRenders})`);

          const nextPreMid = new Date("2026-12-29T20:55:00Z");
          const nextPostMid = new Date("2026-12-29T21:00:05Z");
          state.activeTab = "times";
          state.hijri = computeAutoHijriDate(nextPreMid);
          syncHijriRollover(nextPreMid);
          trackerRenders = 0;
          timesRenders = 0;
          const rolledHome = syncHijriRollover(nextPostMid);
          assert(rolledHome === true && timesRenders === 1, `syncHijriRollover at 00:00:05 on Home must roll over and renderWorshipTimes (rolled=${rolledHome}, renders=${timesRenders})`);
        }
      );
    }

    // 7. Legal-midnight evening carryover after 12:00 AM (Madrid, Paris, Casablanca — June 21, 2026)
    {
      const summerCities = [
        { name: "Madrid", coords: { lat: 40.4168, lng: -3.7038 }, tz: "Europe/Madrid", beforeIso: "2026-06-20T22:15:00Z" },
        { name: "Paris", coords: { lat: 48.8566, lng: 2.3522 }, tz: "Europe/Paris", beforeIso: "2026-06-20T22:25:00Z" },
        { name: "Casablanca", coords: { lat: 33.5731, lng: -7.5898 }, tz: "Africa/Casablanca", beforeIso: "2026-06-20T23:10:00Z" }
      ];
      for (const city of summerCities) {
        const tBefore = new Date(city.beforeIso);
        applyCityState(city.coords, city.name, "", city.tz);
        state.hijri = computeAutoHijriDate(tBefore);
        invalidateWorshipCache();
        buildWorshipStations(tBefore);
        const beforeCore = worshipCache.coreStations || [];
        const ishaBefore = getStationById(beforeCore, "isha");
        const maghribBefore = getStationById(beforeCore, "maghrib");
        const watiraBefore = getStationById(beforeCore, "watira");
        assert(maghribBefore && tBefore >= maghribBefore.time && tBefore <= maghribBefore.endTime && ishaBefore && tBefore >= ishaBefore.time && tBefore <= ishaBefore.endTime && watiraBefore && tBefore >= watiraBefore.time && tBefore <= watiraBefore.endTime, `${city.name} pre-legal-midnight (${city.beforeIso}): maghrib, isha, and watira must stay active`);
        const legalMidnightMs = ishaBefore.endTime.getTime();
        assert(legalMidnightMs > tBefore.getTime() && watiraBefore.endTime.getTime() === legalMidnightMs, `${city.name} pre-legal-midnight: isha & watira endTime must align to ongoing legal midnight`);
        for (const dayId of ["subh", "dhuhr", "asr", "ghuroob"]) {
          const dst = getStationById(beforeCore, dayId);
          assert(dst && TzDate.getCivilDateKey(dst.time, city.tz) === "2026-06-21", `${city.name} pre-legal-midnight: daytime station ${dayId} must already reflect 2026-06-21`);
        }

        const tAfter = new Date(legalMidnightMs + 1);
        assert(!isWorshipCacheValid(tAfter), `${city.name}: worshipCache must invalidate 1ms after legal midnight`);
        buildWorshipStations(tAfter);
        const afterCore = worshipCache.coreStations || [];
        for (const eveId of ["maghrib", "isha", "watira"]) {
          const est = getStationById(afterCore, eveId);
          const beforeSt = getStationById(beforeCore, eveId);
          assert(est && est.time > tAfter && beforeSt && est.time.getTime() > beforeSt.time.getTime() + 18 * 3600000, `${city.name} post-legal-midnight: ${eveId} must roll to June 21 upcoming evening`);
        }
        // Pre-midnight carried evening prayers keep yesterday's sunset as nightStart
        for (const carriedId of ["maghrib", "nafila_maghrib", "ghufayla", "isha", "watira"]) {
          const cst = getStationById(beforeCore, carriedId);
          assert(cst && cst.nightStart && TzDate.getCivilDateKey(cst.nightStart, city.tz) === "2026-06-20", `${city.name} pre-legal-midnight carried ${carriedId} must anchor nightStart to 2026-06-20 sunset (got ${cst?.nightStart?.toISOString()})`);
        }
      }

      // High-latitude post-midnight iftar grace carryover (Oslo, Helsinki, Reykjavik — June 20–21, 2026)
      const highLatIftarCities = [
        { name: "Oslo", coords: { lat: 59.9139, lng: 10.7522 }, tz: "Europe/Oslo", beforeIso: "2026-06-20T21:58:00Z", afterIso: "2026-06-20T22:02:00Z" },
        { name: "Helsinki", coords: { lat: 60.1699, lng: 24.9384 }, tz: "Europe/Helsinki", beforeIso: "2026-06-20T20:58:00Z", afterIso: "2026-06-20T21:02:00Z" },
        { name: "Reykjavik", coords: { lat: 64.1466, lng: -21.9426 }, tz: "Atlantic/Reykjavik", beforeIso: "2026-06-20T23:58:00Z", afterIso: "2026-06-21T00:10:00Z" }
      ];
      for (const city of highLatIftarCities) {
        applyCityState(city.coords, city.name, "", city.tz);
        state.hijriOffset = 0;
        let preKey = "";
        for (const [phase, iso, expectedCivil] of [["before civil midnight", city.beforeIso, "2026-06-20"], ["after civil midnight", city.afterIso, "2026-06-21"]]) {
          const t = new Date(iso);
          assert(TzDate.getCivilDateKey(t, city.tz) === expectedCivil, `${city.name} ${phase}: expected civil date ${expectedCivil}`);
          state.hijri = computeAutoHijriDate(t);
          invalidateWorshipCache();
          buildWorshipStations(t);
          const core = worshipCache.coreStations || [];
          const mag = getStationById(core, "maghrib");
          const ift = getStationById(core, "iftar");
          assert(Boolean(mag?.completionDayKey) && Boolean(ift?.completionDayKey) && ift.completionDayKey === mag.completionDayKey, `${city.name} ${phase} (${iso}): iftar.completionDayKey (${ift?.completionDayKey}) must equal maghrib.completionDayKey (${mag?.completionDayKey})`);
          if (!preKey) preKey = ift.completionDayKey;
          else assert(ift.completionDayKey === preKey, `${city.name} after civil midnight: iftar.completionDayKey (${ift?.completionDayKey}) must preserve pre-midnight key (${preKey})`);
        }
      }
    }

    // 7. Pre-Fajr evening prayer nightStart anchoring, zero duplicate SW evening alerts, and Worker tag parity
    withMockEnv(
      {
        state: {
          coords: state.coords,
          location: state.location,
          showIshaOpt: true,
          alertPrefs: {
            ...(state.alertPrefs || {}),
            enabled: true, preAlertMinutes: 10, fajr: true, shuruq: false, dhuhr: true, asr: true,
            maghrib: true, isha: true, imsak: true, iftar: true, nawafil: true, extraStations: true,
            nightPrayer: true, hijriOccasions: false
          }
        },
        cleanup: invalidateWorshipCache
      },
      () => {
        for (const city of [
          { name: "Najaf", coords: { lat: 31.9996, lng: 44.3145 }, tz: "Asia/Baghdad", preFajrIso: "2026-02-20T00:30:00Z", dayKey: "2026-02-20", prevKey: "2026-02-19" },
          { name: "London", coords: { lat: 51.5074, lng: -0.1278 }, tz: "Europe/London", preFajrIso: "2026-02-20T03:00:00Z", dayKey: "2026-02-20", prevKey: "2026-02-19" },
          { name: "Reykjavik", coords: { lat: 64.1466, lng: -21.9426 }, tz: "Atlantic/Reykjavik", preFajrIso: "2026-02-20T04:00:00Z", dayKey: "2026-02-20", prevKey: "2026-02-19" }
        ]) {
          const ref = new Date(city.preFajrIso);
          const { core } = buildSlice(ref, { coords: city.coords, location: { cityAr: city.name, tz: city.tz, source: "manual" }, autoHijri: true, invalidate: true });
          for (const evePrayerId of ["maghrib", "nafila_maghrib", "ghufayla", "isha", "watira"]) {
            const st = getStationById(core, evePrayerId);
            assert(st?.nightStart && TzDate.getCivilDateKey(st.nightStart, city.tz) === city.dayKey, `${city.name} pre-Fajr ${evePrayerId} nightStart must anchor to ${city.dayKey} sunset (got ${st?.nightStart ? TzDate.getCivilDateKey(st.nightStart, city.tz) : "missing"})`);
          }
          for (const ongoingId of ["eve_deeds", "layl", "sahar"]) {
            const st = getStationById(core, ongoingId);
            assert(st?.nightStart && TzDate.getCivilDateKey(st.nightStart, city.tz) === city.prevKey, `${city.name} pre-Fajr ongoing ${ongoingId} nightStart must stay on ${city.prevKey} sunset (got ${st?.nightStart ? TzDate.getCivilDateKey(st.nightStart, city.tz) : "missing"})`);
          }
          const items = Array.isArray(buildSwSchedulePayload(ref, core)?.stations) ? buildSwSchedulePayload(ref, core).stations : [];
          const seenIdTime = new Set();
          for (const item of items) {
            const k = `${item.id}@${item.timeMs}`;
            assert(!seenIdTime.has(k), `${city.name} pre-Fajr SW schedule emitted duplicate alert ${k} (tag=${item.tag})`);
            seenIdTime.add(k);
          }
          const magItem = items.find(it => it.id === "maghrib" && !it.isPreAlert && TzDate.getCivilDateKey(new Date(it.timeMs), city.tz) === city.dayKey);
          const ishaItem = items.find(it => it.id === "isha" && !it.isPreAlert && TzDate.getCivilDateKey(new Date(it.timeMs), city.tz) === city.dayKey);
          assert(magItem && magItem.tag === `${city.dayKey}-maghrib`, `${city.name} pre-Fajr SW maghrib tag must match Worker tag ${city.dayKey}-maghrib (got ${magItem?.tag})`);
          assert(ishaItem && ishaItem.tag === `${city.dayKey}-isha`, `${city.name} pre-Fajr SW isha tag must match Worker tag ${city.dayKey}-isha (got ${ishaItem?.tag})`);
        }
      }
    );

    // 8. Decoupled civil-day and nocturnal bucket lookups (Baghdad Friday 2027-01-01 at 02:00, 12:30, 19:00)
    {
      state.coords = { ...BAGHDAD_COORDS };
      state.location = { name: "بغداد", label: "بغداد", tz: BAGHDAD_TZ, source: "manual" };
      state.hijriOffset = 0;
      const fri0200 = buildSlice(new Date("2026-12-31T23:00:00Z"), { hijri: null, invalidate: true }); // 02:00 Baghdad Fri
      const fri1230 = buildSlice(new Date("2027-01-01T09:30:00Z"), { hijri: null, invalidate: true }); // 12:30 Baghdad Fri
      const fri1900 = buildSlice(new Date("2027-01-01T16:00:00Z"), { hijri: null, invalidate: true }); // 19:00 Baghdad Fri

      const collectTimedAndAnytimeIds = slice => {
        const ids = new Set();
        for (const d of slice.anytime || []) if (d?.rawItem?.id != null) ids.add(d.rawItem.id);
        for (const st of slice.stations || []) if (st?.rawItem?.id != null) ids.add(st.rawItem.id);
        for (const list of (slice.grouped || new Map()).values()) {
          for (const d of list) if (d?.rawItem?.id != null) ids.add(d.rawItem.id);
        }
        return ids;
      };
      const ids0200 = collectTimedAndAnytimeIds(fri0200);
      const ids1230 = collectTimedAndAnytimeIds(fri1230);
      const ids1900 = collectTimedAndAnytimeIds(fri1900);
      for (const [label, idSet, slice] of [["02:00 pre-Fajr", ids0200, fri0200], ["12:30 daytime", ids1230, fri1230], ["19:00 post-sunset", ids1900, fri1900]]) {
        assert(idSet.has(304), `Baghdad Friday ${label}: standalone Nudba (#304) must remain present across full civil day`);
        assert(idSet.has(36), `Baghdad Friday ${label}: Friday Dhuhr (#36) must remain present across full civil day`);
        assert((slice.anytime || []).length >= 20, `Baghdad Friday ${label}: Friday/Rajab anytimeDeeds must remain populated (got ${(slice.anytime || []).length})`);
      }
      assert((fri0200.grouped.get("eve_deeds") || []).length > 0, "Baghdad Friday 02:00 pre-Fajr must retain ongoing Friday eve_deeds");
      assert((fri1900.grouped.get("eve_deeds") || []).length > 0, "Baghdad Friday 19:00 post-sunset must retain Saturday/Rajab eve_deeds");

      // Round 74: Dual-phase timed item ID 120 emits both eve_deeds (nightDayKey) and dhuhr (civilDayKey) on 15 Sha'ban eve/pre-Fajr without duplicating anytime or prayer_triggers items
      {
        const shabanEve2030 = new Date("2027-01-22T17:30:00Z"); // 20:30 Baghdad (14 Sha'ban civil / 15 Sha'ban eve)
        const shabanPreFajr0230 = new Date("2027-01-22T23:30:00Z"); // 02:30 Baghdad (15 Sha'ban civil / 15 Sha'ban eve)
        const shabanDay1000 = new Date("2027-01-23T07:00:00Z"); // 10:00 Baghdad (15 Sha'ban daytime)
        for (const [lbl, dt] of [["14 Sha'ban 20:30", shabanEve2030], ["15 Sha'ban 02:30", shabanPreFajr0230]]) {
          const sl = buildSlice(dt, { hijri: null, invalidate: true });
          const nightKey = getIslamicDayKey(dt);
          const civilKey = getCivilWorshipDayKey(dt);
          const eve120 = (sl.grouped.get("eve_deeds") || []).filter(d => d?.rawItem?.id === 120);
          const dhuhr120 = (sl.grouped.get("dhuhr") || []).filter(d => d?.rawItem?.id === 120);
          assert(eve120.length === 1 && eve120[0].completionDayKey === nightKey, `${lbl}: ID 120 must appear once in eve_deeds with nightDayKey ${nightKey} (got count=${eve120.length}, key=${eve120[0]?.completionDayKey})`);
          assert(dhuhr120.length === 1 && dhuhr120[0].completionDayKey === civilKey, `${lbl}: ID 120 must appear once in dhuhr with civilDayKey ${civilKey} (got count=${dhuhr120.length}, key=${dhuhr120[0]?.completionDayKey})`);
          // Dual-phase anytime items (56, 119, 121) must not duplicate across eve_deeds and anytimeDeeds
          for (const anyId of [56, 119, 121]) {
            const eveCount = (sl.grouped.get("eve_deeds") || []).filter(d => d?.rawItem?.id === anyId).length;
            const anyCount = (sl.anytime || []).filter(d => d?.rawItem?.id === anyId).length;
            assert(eveCount + anyCount <= 1, `${lbl}: dual-phase anytime ID ${anyId} must not duplicate (eve=${eveCount}, anytime=${anyCount})`);
          }
        }
        const day15Slice = buildSlice(shabanDay1000, { hijri: null, invalidate: true });
        assert((day15Slice.grouped.get("dhuhr") || []).filter(d => d?.rawItem?.id === 120).length === 1, "15 Sha'ban 10:00: ID 120 must appear once in dhuhr drawer");
        assert((day15Slice.grouped.get("eve_deeds") || []).filter(d => d?.rawItem?.id === 120).length === 0, "15 Sha'ban 10:00: ID 120 must NOT appear in eve_deeds during daytime");
        // Dual-phase prayer_triggers items (104 in Rajab, 131 in Ramadan) must not duplicate inside any prayer drawer
        const rajabEveSlice = buildSlice(new Date("2026-12-27T16:00:00Z"), { hijri: null, invalidate: true });
        for (const pId of ["subh", "dhuhr", "asr", "maghrib", "isha"]) {
          const c104 = (rajabEveSlice.grouped.get(pId) || []).filter(d => d?.rawItem?.id === 104).length;
          assert(c104 <= 1, `Rajab eve: prayer_triggers ID 104 must not duplicate in ${pId} drawer (got ${c104})`);
        }
      }

      // Hero openHeroEntry must forward completionDayKey as dateKey to openTimesDeed
      const timesSrc = readText("assets/js/pages/times.js");
      assert(
        /openTimesDeed\(entry\.item\.rawItem,\s*\{\s*triggerEl,\s*dateKey:\s*entry\.item\.completionDayKey\s*\}\)/.test(timesSrc),
        "times.js openHeroEntry must forward dateKey: entry.item.completionDayKey to openTimesDeed"
      );
    }
  });

  return validatorResult(
    "night-deeds-day-boundaries",
    errors,
    "Bedtime/untimed placement in anytimeDeeds, dual morning+evening repetition, genuine eve_deeds specificity sorting, and strict sunset vs 12:00 AM civil day-boundary separation verified"
  );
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
    await validateNormArMemoization(ds),
    await validateNightDeedsAndDayBoundaries(ds)
  ];
  return validatorResult("schedule-occasions", parts.flatMap(p => p.errors || []), parts.map(p => `${p.name}: ${p.summary}`).join(" | "));
}

await runCli(import.meta.url, [validateTimingAccuracy, validateAstroEngine, validateScheduleOccasions], { loadDatasets: true });
