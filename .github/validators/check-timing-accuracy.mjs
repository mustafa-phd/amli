// Consolidated timing-windows + devotional-timing-accuracy validator
import { runCli, loadCoreDatasets, readJson, readText, createAssert, stripArabicDiacritics } from "./lib/load-data.mjs";
import { createMockDocument, withMockEnv, withWorshipEnv, withFullCatalogWorshipEnv, createMockServiceWorker, createFakeFrameScheduler, BAGHDAD_COORDS, BAGHDAD_TZ, installMockNotification, createMockStorage } from "./lib/mocks.mjs";
import { deriveAnnualLabelAr, extractEmbeddedAnnualTimingSpans } from "./build-catalog.mjs";
import AstroEngine from "../../assets/js/astro-engine.js";
import WorshipSchedule from "../../assets/js/worship-engine.js";
import TzDate, {
  state,
  coreHooks,
  lazyHooks,
  HIJRI_CONFIG,
  ALERT_PREFS_KEY,
  HIJRI_OFFSET_KEY
} from "../../assets/js/state.js";
import {
  invalidateWorshipCache,
  syncHijriRollover,
  setHijriOffset,
  triggerBackgroundAlertSync,
  dismissToast,
  getHijriDateKey,
  getItemProgress,
  computeAutoHijriDate,
  monthLen,
  hijriToGregorian,
  fmtTime,
  fmtTimeWithSeconds,
  DEFAULT_CALC_SETTINGS
} from "../../assets/js/core-app.js";
import {
  buildWorshipStations,
  worshipCache
} from "../../assets/js/worship-engine.js";
import { handleCrossTabStorageEvent } from "../../assets/js/cross-tab-sync.js";
import {
  computeMonthlyTimetable,
  clearMonthlyTimetableCache
} from "../../assets/js/imsakiyah-modal.js";
const PrayerTiming = AstroEngine;
const SunsetBoundary = AstroEngine;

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
const ARABIC_LETTER_RE = /[\u0600-\u06FF]/;
const NIGHT_WORDING_RE = /(?:وليالي|وليلة|ليالي|ليلة|أسحار|سحر)/;
const DAY_WORDING_RE = /(?:أيام|يوم|نهار)/;

// Semantic timing guard patterns & canonical IDs (scoped to entry_kind === "practice")
const POST_OBLIGATORY_PRAYER_RE = /(?:بعد|عقب)\s+(?:كل\s+)?(?:صلاة\s+(?:مفروضة|واجبة)|الصلوات\s+الفرائض|(?:ال)?فريضة|الفرائض)/;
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

function validateSolarRange(idStr, label, sr, errors) {
  if (!sr || typeof sr !== "object" || Array.isArray(sr)) {
    errors.push(`ID ${idStr}: ${label} must be an object`);
    return;
  }
  const { start_month, start_day, end_month, end_day } = sr;
  if (!Number.isInteger(start_month) || start_month < 1 || start_month > 12) {
    errors.push(`ID ${idStr}: ${label}.start_month must be an integer 1..12 (got ${JSON.stringify(start_month)})`);
  }
  if (!Number.isInteger(start_day) || start_day < 1 || start_day > 31) {
    errors.push(`ID ${idStr}: ${label}.start_day must be an integer 1..31 (got ${JSON.stringify(start_day)})`);
  }
  if (!Number.isInteger(end_month) || end_month < 1 || end_month > 12) {
    errors.push(`ID ${idStr}: ${label}.end_month must be an integer 1..12 (got ${JSON.stringify(end_month)})`);
  }
  if (!Number.isInteger(end_day) || end_day < 1 || end_day > 31) {
    errors.push(`ID ${idStr}: ${label}.end_day must be an integer 1..31 (got ${JSON.stringify(end_day)})`);
  }
}

function isGenericSpan(startAnchor, endAnchor) {
  return (
    (startAnchor === "sunrise" && endAnchor === "sunset") ||
    (startAnchor === "sunset" && endAnchor === "next_fajr")
  );
}

function validateSubWindow(idStr, idx, sw, errors) {
  if (!sw || typeof sw !== "object" || Array.isArray(sw)) {
    errors.push(`ID ${idStr} windows[${idx}]: must be an object`);
    return;
  }
  if (sw.phase !== undefined && !VALID_PHASES.has(sw.phase)) {
    errors.push(`ID ${idStr} windows[${idx}]: invalid phase ${JSON.stringify(sw.phase)}`);
  }
  if (!VALID_ANCHORS.has(sw.start_anchor)) {
    errors.push(`ID ${idStr} windows[${idx}]: invalid start_anchor ${JSON.stringify(sw.start_anchor)}`);
  }
  if (!VALID_ANCHORS.has(sw.end_anchor)) {
    errors.push(`ID ${idStr} windows[${idx}]: invalid end_anchor ${JSON.stringify(sw.end_anchor)}`);
  }
  if (sw.start_offset_mins !== undefined && !Number.isFinite(sw.start_offset_mins)) {
    errors.push(`ID ${idStr} windows[${idx}]: non-finite start_offset_mins`);
  }
  if (sw.end_offset_mins !== undefined && !Number.isFinite(sw.end_offset_mins)) {
    errors.push(`ID ${idStr} windows[${idx}]: non-finite end_offset_mins`);
  }
  if (sw.weekdays !== undefined) {
    if (!Array.isArray(sw.weekdays) || sw.weekdays.length === 0) {
      errors.push(`ID ${idStr} windows[${idx}]: weekdays must be a non-empty array when present`);
    } else {
      for (const d of sw.weekdays) {
        if (!Number.isInteger(d) || d < 0 || d > 6) {
          errors.push(`ID ${idStr} windows[${idx}]: invalid weekday ${JSON.stringify(d)}`);
        }
      }
    }
  }
}

export function validateTimingWindows(datasets) {
  const { errors, assert } = createAssert();
  const { full, schedule } = datasets ?? loadCoreDatasets();
  const timing = Object.fromEntries(full.map(item => [String(item.id), item.execution_window]));

  const fullById = new Map(full.map(item => [String(item.id), item]));

  for (const item of full) {
    const idStr = String(item.id);
    const w = timing[idStr];
    if (!w || typeof w !== "object" || Array.isArray(w)) {
      errors.push(`ID ${idStr}: missing or invalid entry in data/timing_windows.json`);
      continue;
    }

    assert(VALID_RECURRENCES.has(w.recurrence), `ID ${idStr}: invalid recurrence ${JSON.stringify(w.recurrence)}`);
    if (typeof w.label_ar !== "string" || !ARABIC_LETTER_RE.test(w.label_ar.trim())) {
      errors.push(`ID ${idStr}: label_ar must be a non-empty Arabic string`);
    } else if (INTERNAL_DEDUP_LABEL_RE.test(w.label_ar)) {
      errors.push(`ID ${idStr}: label_ar must not contain internal deduplication notes (${JSON.stringify(w.label_ar)})`);
    }

    // Strict temporal vs execution_window.recurrence parity
    const expectedRecurrence = TEMPORAL_TO_RECURRENCE.get(item.temporal);
    if (!expectedRecurrence) {
      errors.push(`ID ${idStr}: unrecognized temporal category ${JSON.stringify(item.temporal)}`);
    } else if (w.recurrence !== expectedRecurrence) {
      errors.push(`ID ${idStr}: temporal ${JSON.stringify(item.temporal)} expects recurrence='${expectedRecurrence}', got ${JSON.stringify(w.recurrence)}`);
    }

    // Canonical duplicate pointer invariants
    if (item.canonical_id !== undefined) {
      const target = fullById.get(String(item.canonical_id));
      if (!target || item.canonical_id === item.id) {
        errors.push(`ID ${idStr}: canonical_id=${JSON.stringify(item.canonical_id)} must reference another existing entry`);
      } else {
        assert(item.schedule_mode === "excluded", `ID ${idStr}: duplicate entry with canonical_id=${item.canonical_id} must have schedule_mode='excluded'`);
        assert(item.calendar_rules === undefined, `ID ${idStr}: duplicate entry with canonical_id=${item.canonical_id} must not have calendar_rules`);
        assert(item.requires_wudu === target.requires_wudu, `ID ${idStr}: duplicate entry requires_wudu (${item.requires_wudu}) diverges from canonical ID ${item.canonical_id} (${target.requires_wudu})`);
      }
    } else if (item.schedule_mode === "excluded") {
      errors.push(`ID ${idStr}: schedule_mode='excluded' requires a valid canonical_id (non-duplicate entries must not be excluded)`);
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

    if (w.solar_range !== undefined) {
      validateSolarRange(idStr, "solar_range", w.solar_range, errors);
    }
    if (Array.isArray(w.dates)) {
      for (let i = 0; i < w.dates.length; i++) {
        if (w.dates[i] && w.dates[i].solar_range !== undefined) {
          validateSolarRange(idStr, `dates[${i}].solar_range`, w.dates[i].solar_range, errors);
        }
      }
    }

    if (w.windows !== undefined) {
      if (!Array.isArray(w.windows) || w.windows.length === 0) {
        errors.push(`ID ${idStr}: windows must be a non-empty array when present`);
      } else {
        for (let i = 0; i < w.windows.length; i++) {
          validateSubWindow(idStr, i, w.windows[i], errors);
        }
      }
    }

    if (w.eve_dates !== undefined) {
      if (!Array.isArray(w.eve_dates) || w.eve_dates.length === 0) {
        errors.push(`ID ${idStr}: eve_dates must be a non-empty array when present`);
      } else {
        for (let i = 0; i < w.eve_dates.length; i++) {
          const spec = w.eve_dates[i];
          const validMonth = spec && Number.isInteger(spec.hijri_month) && spec.hijri_month >= 1 && spec.hijri_month <= 12;
          const validDay = spec && (spec.hijri_last_day === true || (Number.isInteger(spec.hijri_day) && spec.hijri_day >= 1 && spec.hijri_day <= 30));
          assert(!(!validMonth || !validDay), `ID ${idStr}: eve_dates[${i}] must specify valid hijri_month (1..12) and hijri_day (1..30) or hijri_last_day=true (got ${JSON.stringify(spec)})`);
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
      const hasSpecificSubDayWindow =
        !isGenericDailyFullDaySpan(w.start_anchor, w.end_anchor);
      if (hasPrayerTriggers || hasSubWindows || hasSpecificSubDayWindow) {
        errors.push(
          `ID ${idStr}: schedule_mode='anytime' conflicts with timed daily execution_window (${w.start_anchor}->${w.end_anchor})`
        );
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
      if (!matchesCanonicalTiming) {
        errors.push(
          `ID ${idStr}: schedule_mode='excluded' with non-'anytime' execution_window must match canonical ID ${JSON.stringify(item.canonical_id)} timing_windows entry (got ${JSON.stringify(w.recurrence)})`
        );
      }
    }
    if (item.schedule_anchor === "layl" && w.end_anchor === "midnight") {
      errors.push(
        `ID ${idStr}: schedule_anchor='layl' conflicts with window ending at 'midnight' (bedtime entries should anchor at 'isha')`
      );
    }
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
        if (missingTriggers.length > 0) {
          errors.push(
            `ID ${idStr}: post-obligatory-prayer practice must declare all five prayer_triggers (missing: ${missingTriggers.join(", ")})`
          );
        }
        if (w.trigger_position !== "after") {
          errors.push(
            `ID ${idStr}: post-obligatory-prayer practice requires trigger_position='after' (got ${JSON.stringify(w.trigger_position)})`
          );
        }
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
        if (!hasSunriseAnchor || !hasSunsetAnchor) {
          errors.push(
            `ID ${idStr}: daily sunrise-and-sunset practice must provide windows[] containing both a sunrise anchor and a sunset anchor`
          );
        }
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
        if (isGenericSpan(w.start_anchor, w.end_anchor) && !hasSpecificPrayerTriggers && !hasSpecificSubWindow) {
          errors.push(
            `ID ${idStr}: annual prayer-anchored practice cannot rely on generic ${w.start_anchor}->${w.end_anchor} span without specific prayer anchors or prayer_triggers`
          );
        }
        if (AFTER_MAGHRIB_TITLE_RE.test(title)) {
          const triggers = Array.isArray(w.prayer_triggers) ? w.prayer_triggers : [];
          if (!triggers.includes("maghrib") || w.trigger_position !== "after") {
            errors.push(
              `ID ${idStr}: annual post-Maghrib practice must declare prayer_triggers including 'maghrib' with trigger_position='after'`
            );
          }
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
        if (MAGHRIB_TO_ISHA_WORDING_RE.test(anytimeTimingCorpus)) {
          errors.push(
            `ID ${idStr}: practice prescribing 'بين المغرب والعشاء' cannot use recurrence='anytime'`
          );
        }
        if (FIVE_PRAYER_DAILY_WORDING_RE.test(anytimeTimingCorpus)) {
          errors.push(
            `ID ${idStr}: practice prescribing five-prayer daily timing cannot use recurrence='anytime'`
          );
        }
        if (FAJR_AND_MAGHRIB_DAILY_WORDING_RE.test(anytimeTimingCorpus)) {
          errors.push(
            `ID ${idStr}: practice prescribing post-Fajr-and-Maghrib daily timing cannot use recurrence='anytime'`
          );
        }
        if (labelAr.includes("قبل النوم")) {
          errors.push(
            `ID ${idStr}: bedtime practice ('قبل النوم') cannot use recurrence='anytime'`
          );
        }
        if (item.entry_kind === "practice") {
          const strippedAnytimeCorpus = stripArabicDiacritics(anytimeTimingCorpus);
          const weekdayEveMatch = strippedAnytimeCorpus.match(WEEKDAY_EVE_PRESCRIPTION_RE);
          if (weekdayEveMatch) {
            errors.push(
              `ID ${idStr}: practice prescribing weekday eve '${weekdayEveMatch[0]}' cannot use recurrence='anytime'`
            );
          }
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
        if (!hasFajrSub || !hasMaghribSub) {
          errors.push(
            `ID ${idStr}: daily fajr+maghrib practice must provide explicit dual windows[] (fajr->sunrise and maghrib->isha)`
          );
        }
      }

      // 4c. In-sujood obligatory-prayer practices must use trigger_position='during' across all 5 prayers
      if (IN_PRAYER_SUJOOD_RE.test(combinedTimingText)) {
        const triggers = Array.isArray(w.prayer_triggers) ? w.prayer_triggers : [];
        const hasAll5 = ALL_OBLIGATORY_PRAYERS.every(p => triggers.includes(p));
        if (w.trigger_position !== "during" || !hasAll5 || w.start_anchor !== "fajr" || w.end_anchor !== "isha") {
          errors.push(
            `ID ${idStr}: in-sujood obligatory-prayer practice must use trigger_position='during' across all 5 prayers (fajr->isha)`
          );
        }
      }

      // 5. Require schedule_mode and schedule_anchor on timed daily practices
      if (item.schedule_mode !== "excluded" && w.recurrence === "daily" && item.schedule_mode !== "anytime") {
        if (item.schedule_mode !== "timed" || typeof item.schedule_anchor !== "string" || !item.schedule_anchor.trim()) {
          errors.push(
            `ID ${idStr}: timed daily practice must declare schedule_mode='timed' and a non-empty schedule_anchor (got mode=${JSON.stringify(item.schedule_mode)}, anchor=${JSON.stringify(item.schedule_anchor)})`
          );
        }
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
  const weekdayBuckets = datasets?.buckets?.weekday ?? readJson("data/calendar_schedule.json")?.buckets?.weekday ?? {};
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
      ids: ["182"], ew: { recurrence: "annual", hijri_month: 12, is_eve: false, start_anchor: "fajr", end_anchor: "sunset", label_ar: "سنوي • من 1 إلى 9 ذي الحجة" },
      check: (_it, ew) => {
        const w = Array.isArray(ew?.windows) ? ew.windows : [];
        return ew?.hijri_day_range?.start === 1 && ew?.hijri_day_range?.end === 9 && w.length === 2 &&
          w.some(sw => sw?.start_anchor === "fajr" && sw.end_anchor === "sunrise" && sw.start_offset_mins === 15 && sw.end_offset_mins === 0) &&
          w.some(sw => sw?.start_anchor === "sunset" && sw.end_anchor === "maghrib" && sw.start_offset_mins === -15 && sw.end_offset_mins === 0);
      },
      msg: (_id, _it, ew) => `ID 182 (1-9 Dhu al-Hijjah Imam al-Sadiq dua): expected fajr->sunset with dual after-Fajr (+15m) & before-Maghrib (-15m) windows (got ${JSON.stringify(ew)})`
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
      ids: ["577"], item: { schedule_mode: "timed" }, ew: { recurrence: "daily", trigger_position: "during", start_anchor: "fajr", end_anchor: "isha" },
      check: (_it, ew) => hasAll5(ew),
      msg: (_id, it, ew) => `ID 577 (in-sujood obligatory prayer dua): expected daily timed all-5-prayers with trigger_position='during' and fajr->isha (got mode=${JSON.stringify(it?.schedule_mode)}, ew=${JSON.stringify(ew)})`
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
      ids: ["542", "561", "672", "674"], item: { schedule_mode: "anytime", schedule_anchor: null }, ew: { recurrence: "daily" },
      check: (_it, ew) => !(Array.isArray(ew?.prayer_triggers) && ew.prayer_triggers.length > 0),
      msg: (id, it, ew) => `ID ${id}: expected daily anytime schedule in أعمال اليوم (got mode=${JSON.stringify(it?.schedule_mode)}, anchor=${JSON.stringify(it?.schedule_anchor)}, ew=${JSON.stringify(ew)})`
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
      ids: ["573"], ew: { recurrence: "daily", trigger_position: "before", start_offset_mins: -5, end_offset_mins: 20 },
      check: (_it, ew) => Array.isArray(ew?.prayer_triggers) && ew.prayer_triggers.length === 1 && ew.prayer_triggers[0] === "dhuhr",
      msg: (_id, _it, ew) => `ID 573: must use trigger_position='before' on dhuhr with Zawal offsets -5..+20m (got ${JSON.stringify(ew)})`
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

  return {
    name: "timing-windows",
    ok: errors.length === 0,
    errors,
    summary: `${Object.keys(timing).length} execution windows validated across schema and schedule eve flags`
  };
}

// === PART 2: Devotional Timing Accuracy & Runtime Behavior ===
const NAJAF_COORDS = Object.freeze({ lat: 32.0, lng: 44.336 });
const NAJAF_ENV = Object.freeze({
  coords: NAJAF_COORDS,
  location: { lat: NAJAF_COORDS.lat, lng: NAJAF_COORDS.lng, cityAr: "النجف الأشرف", countryAr: "العراق", tz: BAGHDAD_TZ, source: "manual" },
  cityTimeZone: BAGHDAD_TZ
});

function buildWorshipSlice(now, { hijri, hijriOffset } = {}) {
  if (hijri !== undefined) state.hijri = hijri;
  if (hijriOffset !== undefined) state.hijriOffset = hijriOffset;
  invalidateWorshipCache();
  const stations = buildWorshipStations(now);
  return {
    stations,
    core: worshipCache.coreStations || stations.filter(s => s && s.isCore),
    byId: new Map(stations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]))
  };
}

export async function validateDevotionalTimingAccuracy(datasets) {
  const { errors, assert } = createAssert();
  const full = datasets?.full ?? readJson("data/mafatih_full.json");
  const buckets = datasets?.buckets ?? readJson("data/calendar_schedule.json").buckets;
  const catalogDs = { full, buckets };

  // 1. Cross-tab alertPrefs sync reschedules alert timer & syncs SW
  {
    const ls = createMockStorage();
    const { doc } = createMockDocument({ page: "times", elements: ["notifBtn", "notifIcon", "snack", "snackMsg"] });
    const frames = createFakeFrameScheduler();
    const scheduleCalls = [];
    const swMessages = [];
    await withFullCatalogWorshipEnv(
      {
        datasets: catalogDs,
        globals: {
          document: doc,
          localStorage: ls,
          Notification: { permission: "granted" },
          navigator: { serviceWorker: createMockServiceWorker({ onPostMessage: msg => swMessages.push(msg) }) },
          requestAnimationFrame: frames.requestAnimationFrame,
          cancelAnimationFrame: frames.cancelAnimationFrame
        },
        calcSettings: { ...DEFAULT_CALC_SETTINGS },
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
      async () => {
        ls.setItem(ALERT_PREFS_KEY, JSON.stringify({ enabled: false }));
        handleCrossTabStorageEvent({ key: ALERT_PREFS_KEY, storageArea: ls });
        frames.flush();
        await Promise.resolve();
        assert(scheduleCalls.length === 1 && scheduleCalls[0].count === 0, "Fix 1: cross-tab alertPrefs disable must immediately clear/reschedule nextStationAlertTimer with []");
        assert(swMessages.some(m => m && m.type === "SYNC_PRAYER_SCHEDULE" && Array.isArray(m.schedule?.stations) && m.schedule.stations.length === 0), "Fix 1: cross-tab alertPrefs disable must sync empty schedule to SW");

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
  withFullCatalogWorshipEnv(
    {
      datasets: catalogDs,
      calcSettings: { ...DEFAULT_CALC_SETTINGS },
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
    const frames = createFakeFrameScheduler();
    let cacheCleared = 0;
    let modalRefreshed = 0;
    withWorshipEnv(
      {
        globals: {
          document: doc,
          localStorage: ls,
          requestAnimationFrame: frames.requestAnimationFrame,
          cancelAnimationFrame: frames.cancelAnimationFrame,
          setTimeout: () => 0,
          clearTimeout: () => {}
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
      () => {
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
      const { core: ramCore, byId: ramById } = buildWorshipSlice(lastThirdPlus10, { hijri: { year: 1447, month: 9, day: 21 } });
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
        const { byId: map } = buildWorshipSlice(ts);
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
      const { byId: friDhuhrById } = buildWorshipSlice(dhuhrPlus15);
      for (const id of [37, 38, 52, 53]) {
        const st = friDhuhrById.get(id);
        const isActiveAtDhuhr = Boolean(st && st.time && st.endTime && dhuhrPlus15 >= st.time && dhuhrPlus15 <= st.endTime);
        assert(!isActiveAtDhuhr, `Fix 6b: Friday ID ${id} must be inactive at Dhuhr+15m under default settings (start=${st?.time?.toISOString()})`);
      }
      const st53 = friDhuhrById.get(53);
      assert(st53 && Math.abs(st53.time.getTime() - (friBase.pt.sunset.getTime() - 60 * 60000)) <= 1000 && Math.abs(st53.endTime.getTime() - friBase.pt.sunset.getTime()) <= 1000, `Fix 6b: ID 53 (Dua al-Simat) must span [sunset-60m, sunset] (got ${st53?.time?.toISOString()}..${st53?.endTime?.toISOString()})`);
      const asrPlus15 = new Date(friBase.pt.asr.getTime() + 15 * 60000);
      const { byId: friAsrById } = buildWorshipSlice(asrPlus15);
      for (const id of [37, 38, 52]) {
        const st = friAsrById.get(id);
        assert(st && asrPlus15 >= st.time && asrPlus15 <= st.endTime, `Fix 6b: Friday ID ${id} must be active at astronomical Asr+15m`);
      }
      const maghribPlus20 = new Date(friBase.pt.maghrib.getTime() + 20 * 60000);
      const { byId: friMagById } = buildWorshipSlice(maghribPlus20);
      for (const id of [444, 558, 559, 560, 561, 675, 696]) {
        const st = friMagById.get(id);
        const isActiveAtMag = Boolean(st && st.time && st.endTime && maghribPlus20 >= st.time && maghribPlus20 <= st.endTime);
        assert(!isActiveAtMag, `Fix 6b: Bedtime ID ${id} must be inactive at Maghrib+20m under default settings`);
      }
      const ishaPlus20 = new Date(friBase.pt.isha.getTime() + 20 * 60000);
      const { byId: friIshaById } = buildWorshipSlice(ishaPlus20);
      for (const id of [444, 558, 559, 560, 561, 675, 696]) {
        const st = friIshaById.get(id);
        assert(st && st.untimed === true && st.parentStationId === "anytime_daily", `Fix 6b: Bedtime ID ${id} must live in أعمال اليوم (anytime_daily), not isha`);
      }

      // Fix 7: Upstream eve_deeds stays empty on ordinary nights while IDs 461 and 562 live in anytime_daily (أعمال اليوم)
      const ordBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, new Date("2026-07-21T09:00:00Z"), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
      const afterMid = new Date(ordBase.sunnah.middleOfTheNight.getTime() + 30 * 60000);
      const { byId: ordById } = buildWorshipSlice(afterMid, { hijri: { year: 1448, month: 2, day: 7 } });
      const st461 = ordById.get(461);
      assert(st461 && st461.parentStationId !== "eve_deeds" && st461.parentStationId === "anytime_daily", `Fix 7: ordinary post-midnight item 461 must live in 'anytime_daily', not 'eve_deeds' (got ${JSON.stringify(st461?.parentStationId)})`);
      const eveList = worshipCache.groupedMafatih?.get("eve_deeds") || [];
      assert(eveList.length === 0, `Fix 7: occasion-only eve_deeds must remain empty on an ordinary night (found ${eveList.length} items)`);

      const filteredWithLayl = WorshipSchedule.filterWorshipSchedule(
        worshipCache.coreStations,
        worshipCache.groupedMafatih,
        worshipCache.anytimeDeeds,
        { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nightPrayer: true }
      );
      assert(!filteredWithLayl.coreStations.some(s => s.id === "eve_deeds"), "Fix 7: eve_deeds must stay hidden on an ordinary night when nightPrayer is true");
      assert(!filteredWithLayl.coreStations.some(s => s.id === "sahar"), "Fix 7: empty sahar must stay hidden on an ordinary night");
      const anytimeWithLaylIds = new Set((filteredWithLayl.anytimeDeeds || []).map(d => d.rawItem?.id));
      assert(anytimeWithLaylIds.has(461) && anytimeWithLaylIds.has(562), "Fix 7: IDs 461 and 562 must appear in anytimeDeeds (أعمال اليوم)");

      const filteredNoAdhkar = WorshipSchedule.filterWorshipSchedule(
        worshipCache.coreStations,
        worshipCache.groupedMafatih,
        worshipCache.anytimeDeeds,
        { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, adhkar: false }
      );
      assert(!filteredNoAdhkar.coreStations.some(s => s.id === "eve_deeds"), "Fix 7: eve_deeds must stay hidden when adhkar is false");

      const baghdadNocturnalCases = [
        { label: "2026-03-05T17:00:00Z", date: new Date("2026-03-05T17:00:00Z"), hijri: { year: 1447, month: 9, day: 16 } },
        { label: "2026-03-05T21:30:00Z", date: new Date("2026-03-05T21:30:00Z"), hijri: { year: 1447, month: 9, day: 16 } },
        { label: "2026-03-06T00:30:00Z", date: new Date("2026-03-06T00:30:00Z"), hijri: { year: 1447, month: 9, day: 16 } },
        { label: "2026-07-21 post-midnight", date: afterMid, hijri: { year: 1448, month: 2, day: 7 } }
      ];
      for (const tc of baghdadNocturnalCases) {
        state.hijri = tc.hijri;
        invalidateWorshipCache();
        buildWorshipStations(tc.date);
        const filteredDef = WorshipSchedule.filterWorshipSchedule(
          worshipCache.coreStations,
          worshipCache.groupedMafatih,
          worshipCache.anytimeDeeds,
          WorshipSchedule.DEFAULT_TIMER_FILTERS
        );
        const visibleCoreIdSet = new Set(filteredDef.coreStations.map(s => s.id));
        const visibleDeedIds = new Set();
        filteredDef.groupedMafatih.forEach((deeds, stId) => {
          assert(visibleCoreIdSet.has(stId), `Fix 7 (${tc.label}): groupedMafatih key '${stId}' must exist in filtered.coreStations`);
          for (const d of deeds) {
            if (d?.rawItem?.id != null) visibleDeedIds.add(d.rawItem.id);
          }
        });
        const anytimeIds = new Set(filteredDef.anytimeDeeds.map(d => d?.rawItem?.id));
        assert(anytimeIds.has(461), `Fix 7 (${tc.label}): ID 461 must appear in أعمال اليوم (anytimeDeeds) under DEFAULT_TIMER_FILTERS`);
        assert(anytimeIds.has(562), `Fix 7 (${tc.label}): ID 562 must appear in أعمال اليوم (anytimeDeeds) under DEFAULT_TIMER_FILTERS`);
        for (const hiddenId of [364, 365, 445, 578, 446]) {
          assert(!visibleDeedIds.has(hiddenId) && !anytimeIds.has(hiddenId), `Fix 7 (${tc.label}): hidden night-prayer/nafila ID ${hiddenId} must not appear under DEFAULT_TIMER_FILTERS`);
        }
        // Zero orphaned groupedMafatih keys across all combinations of nightPrayer, nawafil, taqibat, adhkar
        for (const nightPrayer of [false, true]) {
          for (const nawafil of [false, true]) {
            for (const taqibat of [false, true]) {
              for (const adhkar of [false, true]) {
                const combo = WorshipSchedule.filterWorshipSchedule(
                  worshipCache.coreStations,
                  worshipCache.groupedMafatih,
                  worshipCache.anytimeDeeds,
                  { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nightPrayer, nawafil, taqibat, adhkar }
                );
                const comboCoreIds = new Set(combo.coreStations.map(s => s.id));
                for (const stId of combo.groupedMafatih.keys()) {
                  assert(comboCoreIds.has(stId), `Fix 7 (${tc.label}): orphaned groupedMafatih key '${stId}' for filters ${JSON.stringify({ nightPrayer, nawafil, taqibat, adhkar })}`);
                }
              }
            }
          }
        }
      }
    }
  );

  // 5. High-latitude recommended rule uses TwilightAngle above 48° (preserving finite Fajr, ishaToMid >= 30m, smooth transitions <= 5m)
  {
    assert(AstroEngine.HighLatitudeRule.recommended({ latitude: 51.5074 }) === AstroEngine.HighLatitudeRule.TwilightAngle && AstroEngine.HighLatitudeRule.recommended(59.9139) === AstroEngine.HighLatitudeRule.TwilightAngle && AstroEngine.HighLatitudeRule.recommended({ latitude: 48.0 }) === AstroEngine.HighLatitudeRule.MiddleOfTheNight && AstroEngine.HighLatitudeRule.recommended(BAGHDAD_COORDS.lat) === AstroEngine.HighLatitudeRule.MiddleOfTheNight, "Fix 5: HighLatitudeRule.recommended must return TwilightAngle above 48° and MiddleOfTheNight at <= 48°");

    const solsticeCases = [
      { name: "London 2026-06-21", lat: 51.5074, lng: -0.1278, tz: "Europe/London", civil: { year: 2026, month: 6, day: 21 } },
      { name: "Berlin 2026-06-21", lat: 52.52, lng: 13.405, tz: "Europe/Berlin", civil: { year: 2026, month: 6, day: 21 } },
      { name: "Oslo 2026-06-21", lat: 59.9139, lng: 10.7522, tz: "Europe/Oslo", civil: { year: 2026, month: 6, day: 21 } },
      { name: "Stockholm 2026-06-21", lat: 59.3293, lng: 18.0686, tz: "Europe/Stockholm", civil: { year: 2026, month: 6, day: 21 } }
    ];
    for (const tc of solsticeCases) {
      const s = AstroEngine.computeDaySchedule(
        { lat: tc.lat, lng: tc.lng },
        tc.civil,
        { method: "Jafari", highLatitudeRule: "recommended" },
        { timeZone: tc.tz }
      );
      const expectedMid = Math.trunc(s.pt.sunset.getTime() + (s.nextFajr.getTime() - s.pt.sunset.getTime()) / 2);
      const ishaToMidMin = (s.sunnah.middleOfTheNight.getTime() - s.pt.isha.getTime()) / 60000;
      assert(s.sunnah.middleOfTheNight.getTime() === expectedMid && ishaToMidMin >= 30, `Fix 5 (${tc.name}): TwilightAngle summer solstice must keep ishaToMid >= 30m (got ${ishaToMidMin.toFixed(1)}m)`);
    }

    const finiteFajrCases = [
      { name: "Paris 2026-05-15", lat: 48.8566, lng: 2.3522, tz: "Europe/Paris", civil: { year: 2026, month: 5, day: 15 } },
      { name: "London 2026-05-15", lat: 51.5074, lng: -0.1278, tz: "Europe/London", civil: { year: 2026, month: 5, day: 15 } },
      { name: "Berlin 2026-05-15", lat: 52.52, lng: 13.405, tz: "Europe/Berlin", civil: { year: 2026, month: 5, day: 15 } },
      { name: "Oslo 2026-04-10", lat: 59.9139, lng: 10.7522, tz: "Europe/Oslo", civil: { year: 2026, month: 4, day: 10 } }
    ];
    for (const tc of finiteFajrCases) {
      const s = AstroEngine.computeDaySchedule(
        { lat: tc.lat, lng: tc.lng },
        tc.civil,
        { method: "Jafari", highLatitudeRule: "recommended" },
        { timeZone: tc.tz }
      );
      const dayStart = Date.UTC(tc.civil.year, tc.civil.month - 1, tc.civil.day);
      const astroFajrH = AstroEngine.solveAltitudeUtcHours(tc.civil.year, tc.civil.month, tc.civil.day, tc.lat, tc.lng, -16, true);
      const astroFajrMs = Math.trunc(dayStart + astroFajrH * 3600000);
      assert(Number.isFinite(astroFajrH) && Math.abs(s.pt.fajr.getTime() - astroFajrMs) <= 1000, `Fix 5 (${tc.name}): finite astronomical 16-deg Fajr must be preserved (expected ${new Date(astroFajrMs).toISOString()}, got ${s.pt.fajr.toISOString()})`);
    }

    for (const city of [
      { name: "Paris", lat: 48.8566, lng: 2.3522, tz: "Europe/Paris" },
      { name: "London", lat: 51.5074, lng: -0.1278, tz: "Europe/London" },
      { name: "Berlin", lat: 52.52, lng: 13.405, tz: "Europe/Berlin" }
    ]) {
      let prevFajrTod = null;
      let prevIshaTod = null;
      let maxJump = 0;
      for (let d = 0; d < 365; d++) {
        const dt = new Date(Date.UTC(2026, 0, 1 + d));
        const civil = { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
        const base = Date.UTC(civil.year, civil.month - 1, civil.day);
        const s = AstroEngine.computeDaySchedule(
          { lat: city.lat, lng: city.lng },
          civil,
          { method: "Jafari", highLatitudeRule: "recommended" },
          { timeZone: city.tz }
        );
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
    const { buildSwSchedulePayload } = await import("../../assets/js/alert-sync.js");
    const alertPrefs = { enabled: true, extraStations: true, preAlertMinutes: 0 };
    const najafTimes = civil => PrayerTiming.computePrayerTimes(NAJAF_COORDS, civil, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
    withFullCatalogWorshipEnv(
      {
        datasets: catalogDs,
        ...NAJAF_ENV,
        calcSettings: { ...DEFAULT_CALC_SETTINGS },
        stateOverrides: { alertPrefs, hijriOffset: 0 },
        stateKeys: ["hijri", "hijriOffset"]
      },
      () => {
        const getPayloadFor = (isoStr, hijri, hijriOffset = 0) => {
          const now = new Date(isoStr);
          const { core } = buildWorshipSlice(now, { hijri, hijriOffset });
          return buildSwSchedulePayload(now, core);
        };

        // 11 Ramadan 1447 (2026-02-28) pre-Fajr & daytime: both 2026-02-28-sahar and 2026-03-01-sahar align with lastThirdOfTheNight (< 2m day-over-day delta)
        const baseFeb28 = najafTimes({ year: 2026, month: 2, day: 28 });
        const baseMar01 = najafTimes({ year: 2026, month: 3, day: 1 });
        const preFajrPayload = getPayloadFor("2026-02-28T00:30:00+03:00", { year: 1447, month: 9, day: 11 });
        const sahar28 = preFajrPayload.stations.find(s => s.tag === "2026-02-28-sahar");
        const sahar01 = preFajrPayload.stations.find(s => s.tag === "2026-03-01-sahar");
        assert(sahar28 && Math.abs(sahar28.timeMs - baseFeb28.sunnah.lastThirdOfTheNight.getTime()) <= 1000, `Fix 8: 2026-02-28-sahar must align with lastThirdOfTheNight (expected ${baseFeb28.sunnah.lastThirdOfTheNight.toISOString()}, got ${sahar28 ? new Date(sahar28.timeMs).toISOString() : "missing"})`);
        assert(sahar01 && Math.abs(sahar01.timeMs - baseMar01.sunnah.lastThirdOfTheNight.getTime()) <= 1000, `Fix 8: 2026-03-01-sahar must align with lastThirdOfTheNight (expected ${baseMar01.sunnah.lastThirdOfTheNight.toISOString()}, got ${sahar01 ? new Date(sahar01.timeMs).toISOString() : "missing"})`);
        const dayOverDayDeltaMin = Math.abs((sahar01.timeMs - sahar28.timeMs) - 86400000) / 60000;
        assert(dayOverDayDeltaMin < 2, `Fix 8: 2026-02-28-sahar -> 2026-03-01-sahar day-over-day delta must be < 2m (got ${dayOverDayDeltaMin.toFixed(2)}m)`);

        // Boundary 1: 29 Sha'ban 1447 (2026-02-17) evening is 1 Ramadan night -> 2026-02-17-sahar aligns with lastThirdOfTheNight
        const baseFeb17 = najafTimes({ year: 2026, month: 2, day: 17 });
        const saharRam1 = getPayloadFor("2026-02-17T01:00:00+03:00", { year: 1447, month: 8, day: 29 }).stations.find(s => s.tag === "2026-02-17-sahar");
        assert(saharRam1 && Math.abs(saharRam1.timeMs - baseFeb17.sunnah.lastThirdOfTheNight.getTime()) <= 1000, "Fix 8: 29 Sha'ban -> 1 Ramadan boundary (2026-02-17-sahar) must align with lastThirdOfTheNight");

        // Boundary 2: 29 Ramadan -> 30 Ramadan (lastThird) vs 30 Ramadan -> 1 Shawwal (nextFajr - 45m)
        const baseMar18 = najafTimes({ year: 2026, month: 3, day: 18 });
        const baseMar19 = najafTimes({ year: 2026, month: 3, day: 19 });
        const ram29Payload = getPayloadFor("2026-03-18T12:00:00+03:00", { year: 1447, month: 9, day: 29 });
        const saharRam30 = ram29Payload.stations.find(s => s.tag === "2026-03-18-sahar");
        const saharShawwal1 = ram29Payload.stations.find(s => s.tag === "2026-03-19-sahar");
        assert(saharRam30 && Math.abs(saharRam30.timeMs - baseMar18.sunnah.lastThirdOfTheNight.getTime()) <= 1000, "Fix 8: 29 Ramadan -> 30 Ramadan (2026-03-18-sahar) must align with lastThirdOfTheNight");
        assert(saharShawwal1 && Math.abs(saharShawwal1.timeMs - (baseMar19.nextFajr.getTime() - 45 * 60000)) <= 1000, "Fix 8: 30 Ramadan -> 1 Shawwal (2026-03-19-sahar) must return to fajr - 45m");

        // hijriOffset = +1 on 2026-03-18 shifts that night to 1 Shawwal -> fajr - 45m
        const saharOffsetShawwal = getPayloadFor("2026-03-18T01:00:00+03:00", { year: 1447, month: 9, day: 30 }, 1).stations.find(s => s.tag === "2026-03-18-sahar");
        assert(saharOffsetShawwal && Math.abs(saharOffsetShawwal.timeMs - (baseMar18.nextFajr.getTime() - 45 * 60000)) <= 1000, "Fix 8: hijriOffset=+1 on 2026-03-18 must shift night to 1 Shawwal (fajr - 45m)");

        // Fix 8b: Daytime (12:00+03:00) UI stations & SW payload on Ramadan boundaries match after-Maghrib Sahar within 1s
        const daySaharRam1 = getPayloadFor("2026-02-17T12:00:00+03:00", { year: 1447, month: 8, day: 29 }, 0).stations.find(s => s.tag === "2026-02-17-sahar");
        const eveSaharRam1 = getPayloadFor("2026-02-17T19:00:00+03:00", { year: 1447, month: 8, day: 29 }, 0).stations.find(s => s.tag === "2026-02-17-sahar");
        assert(daySaharRam1 && eveSaharRam1 && Math.abs(daySaharRam1.timeMs - eveSaharRam1.timeMs) <= 1000, `Fix 8b: Daytime 29 Sha'ban Sahar must match after-Maghrib Sahar (day=${daySaharRam1?.timeMs}, eve=${eveSaharRam1?.timeMs})`);

        const daySaharShw1 = getPayloadFor("2026-03-19T12:00:00+03:00", { year: 1447, month: 9, day: 30 }, 0).stations.find(s => s.tag === "2026-03-19-sahar");
        const eveSaharShw1 = getPayloadFor("2026-03-19T19:00:00+03:00", { year: 1447, month: 9, day: 30 }, 0).stations.find(s => s.tag === "2026-03-19-sahar");
        assert(daySaharShw1 && eveSaharShw1 && Math.abs(daySaharShw1.timeMs - eveSaharShw1.timeMs) <= 1000 && Math.abs(daySaharShw1.timeMs - (baseMar19.nextFajr.getTime() - 45 * 60000)) <= 1000, `Fix 8b: Daytime 30 Ramadan Sahar must match after-Maghrib Shawwal Sahar (day=${daySaharShw1?.timeMs}, eve=${eveSaharShw1?.timeMs})`);
      }
    );
  }

  // 9. Lazy-load alert-sync.js in times.js coreHooks + empty-station short-circuit
  {
    const swMessages = [];
    const { doc } = createMockDocument({ page: "times", elements: ["snack", "snackMsg", "a11yStatus"] });
    const ls = createMockStorage();
    await withFullCatalogWorshipEnv(
      {
        datasets: catalogDs,
        globalKeys: ["document", "window", "localStorage", "Notification", "navigator", "setTimeout", "clearTimeout"],
        calcSettings: { ...DEFAULT_CALC_SETTINGS },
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
            cleanup() {
              coreHooks.scheduleNextStationAlert?.(new Date(), [], []);
            }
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
    await withFullCatalogWorshipEnv(
      {
        datasets: catalogDs,
        globalKeys: ["document", "window", "localStorage", "Notification", "navigator"],
        coords: RIYADH_COORDS,
        location: { lat: RIYADH_COORDS.lat, lng: RIYADH_COORDS.lng, cityAr: "الرياض", countryAr: "السعودية", tz: RIYADH_TZ, source: "manual" },
        cityTimeZone: RIYADH_TZ,
        calcSettings: { ...DEFAULT_CALC_SETTINGS },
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
          const baseFeb17 = PrayerTiming.computePrayerTimes(RIYADH_COORDS, { year: 2026, month: 2, day: 17 }, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: RIYADH_TZ });
          state.hijriOffset = -1;
          state.hijri = { year: 1447, month: 8, day: 27 };
          invalidateWorshipCache();
          const st1 = buildWorshipStations(ref).filter(s => s && s.isCore);
          const p1 = syncScheduleToServiceWorker(ref, st1, true);
          const saharBefore = p1.stations.find(s => s.tag === "2026-02-17-sahar");

          state.hijriOffset = 0;
          state.hijri = { year: 1447, month: 8, day: 28 };
          const p2 = syncScheduleToServiceWorker(ref, st1, false);
          const saharAfter = p2.stations.find(s => s.tag === "2026-02-17-sahar");
          assert(saharBefore && saharAfter && saharBefore.timeMs !== saharAfter.timeMs && Math.abs(saharAfter.timeMs - baseFeb17.sunnah.lastThirdOfTheNight.getTime()) <= 1000, `Fix 10: unforced syncScheduleToServiceWorker must invalidate preSig on hijriOffset change and rebuild 2026-02-17-sahar (before=${saharBefore?.timeMs}, after=${saharAfter?.timeMs})`);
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
    const frames = createFakeFrameScheduler();
    const sampleItem = {
      id: 9901,
      title: "دعاء تجريبي",
      main: "أدعية يومية",
      arabic_text: "اللهم صل على محمد وآل محمد",
      guide: { steps: ["اقرأ الدعاء"] }
    };

    await withWorshipEnv(
      {
        globals: {
          document: doc,
          localStorage: ls,
          window: { location: { search: "?id=9901&from=times", pathname: "/aml.html", href: "https://amli.local/aml.html?id=9901&from=times" } },
          location: { search: "?id=9901&from=times", pathname: "/aml.html", href: "https://amli.local/aml.html?id=9901&from=times" },
          requestAnimationFrame: frames.requestAnimationFrame,
          cancelAnimationFrame: frames.cancelAnimationFrame,
          setTimeout: () => 0,
          clearTimeout: () => {}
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
      async () => {
        await openItemReader(sampleItem, { dateObj: state.hijri });
        assert(state.activeReader?.dateKey === "1447-10-01", `Fix 11: initial reader dateKey must be 1447-10-01 (got ${state.activeReader?.dateKey})`);
        assert(typeof completeBtn.onclick === "function", "Fix 11: #readerCompleteBtn.onclick must be bound when opened with from=times");

        // 11a. Foreground syncHijriRollover refreshes active reader dateKey
        const rolled = syncHijriRollover(new Date("2026-03-22T12:00:00+03:00"));
        const rolledKey = getHijriDateKey(state.hijri);
        assert(rolled === true && state.activeReader?.dateKey === rolledKey, `Fix 11a: foreground syncHijriRollover must refresh state.activeReader.dateKey to ${rolledKey} (got ${state.activeReader?.dateKey})`);

        // 11b. In-page setHijriOffset refreshes active reader dateKey
        setHijriOffset(1);
        const offsetKey = getHijriDateKey(state.hijri);
        assert(state.activeReader?.dateKey === offsetKey, `Fix 11b: setHijriOffset(1) must refresh state.activeReader.dateKey to ${offsetKey} (got ${state.activeReader?.dateKey})`);

        // 11c. Cross-tab HIJRI_OFFSET_KEY storage event refreshes active reader dateKey
        ls.setItem(HIJRI_OFFSET_KEY, "-1");
        handleCrossTabStorageEvent({ key: HIJRI_OFFSET_KEY, storageArea: ls });
        frames.flush();
        const crossTabKey = getHijriDateKey(state.hijri);
        assert(state.activeReader?.dateKey === crossTabKey, `Fix 11c: cross-tab HIJRI_OFFSET_KEY sync must refresh state.activeReader.dateKey to ${crossTabKey} (got ${state.activeReader?.dateKey})`);

        // 11d. #readerCompleteBtn.onclick resolves live dateKey from state.hijri even without re-render
        const staleKey = state.activeReader.dateKey;
        state.hijri = { year: 1447, month: 10, day: 15 };
        completeBtn.onclick();
        assert(state.activeReader?.dateKey === "1447-10-15", `Fix 11d: #readerCompleteBtn.onclick must sync state.activeReader.dateKey to live 1447-10-15 (got ${state.activeReader?.dateKey})`);
        assert(getItemProgress("1447-10-15", "m-9901").done === true, "Fix 11d: #readerCompleteBtn.onclick must write done=true to live dateKey 1447-10-15");
        assert(getItemProgress(staleKey, "m-9901").done === false, `Fix 11d: #readerCompleteBtn.onclick must NOT write completion to stale dateKey ${staleKey}`);

        // 11e. openItemReader computes fresh dateKey if state.hijri changes while fetchItemDetail is pending
        const asyncItem = { id: 9902, title: "دعاء غير متزامن", main: "أدعية يومية" };
        state.hijri = { year: 1447, month: 10, day: 16 };
        let resolveDetail;
        const pendingDetail = new Promise(res => { resolveDetail = res; });
        const savedFetchDetail = coreHooks.fetchItemDetail;
        try {
          coreHooks.fetchItemDetail = () => pendingDetail;
          const openPromise = openItemReader(asyncItem, { dateObj: state.hijri });
          state.hijri = { year: 1447, month: 10, day: 17 };
          resolveDetail({ id: 9902, arabic_text: "نص الدعاء", guide: { steps: ["خطوة"] } });
          await openPromise;
          assert(state.activeReader?.dateKey === "1447-10-17", `Fix 11e: openItemReader must compute fresh dateKey 1447-10-17 when state.hijri rolls over during fetchItemDetail (got ${state.activeReader?.dateKey})`);
        } finally {
          coreHooks.fetchItemDetail = savedFetchDetail;
        }
      }
    );
  }

  // 12. nafila_dhuhr.endTime aligns with dhuhr.endTime (10-minute Asr reserve window before sunset)
  withFullCatalogWorshipEnv(
    {
      datasets: catalogDs,
      calcSettings: { ...DEFAULT_CALC_SETTINGS },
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
    const heroFnMatch = timesSrc.match(/function updateHeroClock\([\s\S]*?\n\}/);
    assert(Boolean(heroFnMatch) && heroFnMatch[0].includes("WorshipSchedule.filterWorshipSchedule(stations, worshipCache.groupedMafatih || null, [], state.timerFilters)") && !heroFnMatch[0].includes("filterWorshipSchedule(stations, null,") && !heroFnMatch[0].includes("new Map()"), "Fix 13: times.js updateHeroClock must pass worshipCache.groupedMafatih || null (not null or new Map()) to WorshipSchedule.filterWorshipSchedule");
    assert(Boolean(heroFnMatch) && heroFnMatch[0].includes("s.isStandaloneTimed") && !heroFnMatch[0].includes("!s.isCore || s.rawItem"), "Fix 13b: times.js updateHeroClock must include filtered standalone timed deeds rather than rejecting !s.isCore || s.rawItem");

    withFullCatalogWorshipEnv(
      {
        datasets: catalogDs,
        ...NAJAF_ENV,
        calcSettings: { ...DEFAULT_CALC_SETTINGS },
        stateOverrides: { hijriOffset: 0, timerFilters: { ...WorshipSchedule.DEFAULT_TIMER_FILTERS } },
        stateKeys: ["hijri"]
      },
      () => {
        // 19 Ramadan 1447 night in Najaf: sahar has deeds and must remain Hero-eligible; eve_deeds stays heroEligible === false
        const { core: ramCore } = buildWorshipSlice(new Date("2026-03-08T22:00:00+03:00"), { hijri: { year: 1447, month: 9, day: 19 } });
        const heroRes1 = WorshipSchedule.filterWorshipSchedule(ramCore, worshipCache.groupedMafatih || null, [], state.timerFilters);
        const heroRes2 = WorshipSchedule.filterWorshipSchedule(ramCore, worshipCache.groupedMafatih || null, [], state.timerFilters);
        assert(heroRes1 === heroRes2, "Fix 13: repeated Hero filterWorshipSchedule calls with worshipCache.groupedMafatih || null must hit cache");
        const ramSahar = heroRes1.coreStations.find(s => s.id === "sahar");
        assert(Boolean(ramSahar) && ramSahar.heroEligible !== false, "Fix 13: Ramadan 19 night Hero filter with worshipCache.groupedMafatih must retain Hero-eligible sahar station");
        const ramEve = heroRes1.coreStations.find(s => s.id === "eve_deeds");
        assert(!ramEve || ramEve.heroEligible === false, "Fix 13: eve_deeds must remain excluded from Hero countdown (heroEligible === false)");

        // Non-Ramadan night (15 Shawwal 1447): empty sahar must remain hidden
        const { core: shwCore } = buildWorshipSlice(new Date("2026-04-03T22:00:00+03:00"), { hijri: { year: 1447, month: 10, day: 15 } });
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
    const homeIndex = datasets?.homeIndex ?? readJson("data/mafatih_home_index.json");
    const homeById = new Map(homeIndex.map(it => [it.id, it]));
    const expectedNonTaqibatIds = [9, 573, 431, 432, 542, 439, 440, 442, 443, 365, 503];
    const expectedTaqibatIds = [104, 150, 305, 413, 424, 427, 436, 437];

    for (const id of expectedNonTaqibatIds) {
      const item = homeById.get(id);
      assert(Boolean(item), `Fix 15: data/mafatih_home_index.json must contain ID ${id}`);
      if (item) {
        assert(WorshipSchedule.isTaqibatDeed(item) === false, `Fix 15: ID ${id} (${item.title}) must classify as non-taqibat (adhkar)`);
      }
    }
    for (const id of expectedTaqibatIds) {
      const item = homeById.get(id);
      assert(Boolean(item), `Fix 15: data/mafatih_home_index.json must contain ID ${id}`);
      if (item) {
        assert(WorshipSchedule.isTaqibatDeed(item) === true, `Fix 15: ID ${id} (${item.title}) must classify as taqibat`);
      }
    }

    const wrapDeed = (id, extra = {}) => {
      const rawItem = homeById.get(id);
      return { id: `m-${id}`, name: rawItem.title, kind: rawItem.type, rawItem, ...extra };
    };
    const coreFixture = [
      { id: "subh", category: "prayer", isCore: true, time: new Date("2026-07-21T02:00:00Z"), endTime: new Date("2026-07-21T03:30:00Z") },
      { id: "dhuhr", category: "prayer", isCore: true, time: new Date("2026-07-21T09:00:00Z"), endTime: new Date("2026-07-21T15:30:00Z") },
      { id: "asr", category: "prayer", isCore: true, time: new Date("2026-07-21T12:30:00Z"), endTime: new Date("2026-07-21T15:30:00Z") },
      { id: "maghrib", category: "prayer", isCore: true, time: new Date("2026-07-21T16:15:00Z"), endTime: new Date("2026-07-21T20:30:00Z") },
      { id: "isha", category: "prayer", isCore: true, time: new Date("2026-07-21T17:15:00Z"), endTime: new Date("2026-07-21T20:30:00Z") },
      { id: "layl", category: "deed", isCore: true, time: new Date("2026-07-21T21:00:00Z"), endTime: new Date("2026-07-22T02:00:00Z") },
      wrapDeed(9, { isStandaloneTimed: true, parentStationId: "standalone_timed" })
    ];
    const groupedFixture = new Map([
      ["subh", [wrapDeed(305), wrapDeed(413), wrapDeed(424), wrapDeed(427), wrapDeed(436), wrapDeed(437), wrapDeed(104)]],
      ["dhuhr", [wrapDeed(439), wrapDeed(573)]],
      ["asr", [wrapDeed(440)]],
      ["maghrib", [wrapDeed(150), wrapDeed(503), wrapDeed(442)]],
      ["isha", [wrapDeed(443)]],
      ["layl", [wrapDeed(365)]]
    ]);
    const anytimeFixture = [431, 432, 542].map(id => wrapDeed(id));

    const collectVisibleIds = res => {
      const ids = new Set();
      for (const st of res.coreStations || []) {
        if (st?.rawItem?.id != null) ids.add(st.rawItem.id);
      }
      if (res.groupedMafatih) {
        res.groupedMafatih.forEach(list => {
          for (const d of list || []) {
            if (d?.rawItem?.id != null) ids.add(d.rawItem.id);
          }
        });
      }
      for (const d of res.anytimeDeeds || []) {
        if (d?.rawItem?.id != null) ids.add(d.rawItem.id);
      }
      return ids;
    };

    const adhkarOnly = WorshipSchedule.filterWorshipSchedule(
      coreFixture,
      groupedFixture,
      anytimeFixture,
      { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nightPrayer: true, taqibat: false, adhkar: true }
    );
    const adhkarOnlyIds = collectVisibleIds(adhkarOnly);
    for (const id of expectedNonTaqibatIds) {
      assert(adhkarOnlyIds.has(id), `Fix 15: under { taqibat: false, adhkar: true }, ID ${id} must remain visible`);
    }
    for (const id of expectedTaqibatIds) {
      assert(!adhkarOnlyIds.has(id), `Fix 15: under { taqibat: false, adhkar: true }, ID ${id} must be hidden`);
    }

    const taqibatOnly = WorshipSchedule.filterWorshipSchedule(
      coreFixture,
      groupedFixture,
      anytimeFixture,
      { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nightPrayer: true, taqibat: true, adhkar: false }
    );
    const taqibatOnlyIds = collectVisibleIds(taqibatOnly);
    for (const id of expectedTaqibatIds) {
      assert(taqibatOnlyIds.has(id), `Fix 15: under { taqibat: true, adhkar: false }, ID ${id} must remain visible`);
    }
    for (const id of expectedNonTaqibatIds) {
      assert(!taqibatOnlyIds.has(id), `Fix 15: under { taqibat: true, adhkar: false }, ID ${id} must be hidden`);
    }
  }

  return {
    name: "devotional-timing-accuracy",
    ok: errors.length === 0,
    errors,
    summary: "All 8 Devotional Timing Accuracy fixes verified (cross-tab alert reschedule, stale station invalidation, Imsakiyah offset/refresh, Ramadan Sahar last-third + next-day/pre-Fajr alerts, high-lat TwilightAngle >48°, default Asr/Isha triggers, item 461 eve_deeds isolation)"
  };
}

export async function validateTimingAccuracy(datasets) {
  const twRes = await validateTimingWindows(datasets);
  const dtaRes = await validateDevotionalTimingAccuracy(datasets);
  const errors = [...twRes.errors, ...dtaRes.errors];
  return {
    name: "timing-accuracy",
    ok: errors.length === 0,
    errors,
    summary: `${twRes.summary}; ${dtaRes.summary}`
  };
}


// === Astronomical Engine & High-Latitude Timing Validator (merged from check-astro-engine.mjs) ===

const MS_MIN = 60000;

function isFiniteDate(d) {
  return d instanceof Date && Number.isFinite(d.getTime());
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

const coreStationsFromSchedule = (s, extra = {}) =>
  WorshipSchedule.buildCoreWorshipStations({
    dayPt: s.pt, eveningPt: s.pt, eveningSunnah: s.sunnah,
    nextFajr: s.nextFajr, prevSunset: s.prevSunset, ongoingSunnah: s.ongoingNight,
    ...extra
  });

const hasNocturnalOrder = s =>
  s.pt.sunset <= s.pt.maghrib && s.pt.maghrib <= s.pt.isha && s.pt.isha < s.sunnah.middleOfTheNight;

const solveAltitudeMs = (civil, city, angle, isMorning) => {
  const h = AstroEngine.solveAltitudeUtcHours(civil.year, civil.month, civil.day, city.lat, city.lng, angle, isMorning);
  return Number.isFinite(h) ? Math.trunc(Date.UTC(civil.year, civil.month - 1, civil.day) + h * 3600000) : NaN;
};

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
    Intl.DateTimeFormat = function PatchedDTF(...args) {
      if (typeof args[0] === "string" && args[0].includes("islamic-umalqura")) uaqIntlCalls++;
      return new OrigDTF(...args);
    };
    try {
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
    } finally {
      Intl.DateTimeFormat = OrigDTF;
    }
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
    Intl.DateTimeFormat = function PatchedDTF(...args) {
      hotIntlCalls++;
      return new OrigDTF(...args);
    };
    try {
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
    } finally {
      Intl.DateTimeFormat = OrigDTF;
    }
  }

  return {
    name: "astro-engine",
    ok: errors.length === 0,
    errors,
    summary: `${checks} astronomical checks passed (high-lat twilight clamping, midnight order, date-line anchoring, mid-lat 0.0s parity)`
  };
}


await runCli(import.meta.url, validateTimingAccuracy);
