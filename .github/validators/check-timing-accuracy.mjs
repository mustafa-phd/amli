// Consolidated timing-windows + devotional-timing-accuracy validator
import { runCli, loadCoreDatasets, readJson, readText, createAssert, stripArabicDiacritics } from "./lib/load-data.mjs";
import { createMockDocument, withMockEnv, withWorshipEnv, withFullCatalogWorshipEnv, createMockServiceWorker, createFakeFrameScheduler, BAGHDAD_COORDS, BAGHDAD_TZ, installMockNotification, createMockStorage } from "./lib/mocks.mjs";
import { deriveAnnualLabelAr, extractEmbeddedAnnualTimingSpans } from "./build-timing-catalog.mjs";
import AstroEngine from "../../assets/js/astro-engine.js";
import WorshipSchedule from "../../assets/js/worship-engine.js";
import TzDate, {
  state,
  coreHooks,
  lazyHooks,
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
  const errors = [];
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

    if (!VALID_RECURRENCES.has(w.recurrence)) {
      errors.push(`ID ${idStr}: invalid recurrence ${JSON.stringify(w.recurrence)}`);
    }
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
        if (item.schedule_mode !== "excluded") {
          errors.push(`ID ${idStr}: duplicate entry with canonical_id=${item.canonical_id} must have schedule_mode='excluded'`);
        }
        if (item.calendar_rules !== undefined) {
          errors.push(`ID ${idStr}: duplicate entry with canonical_id=${item.canonical_id} must not have calendar_rules`);
        }
        if (item.requires_wudu !== target.requires_wudu) {
          errors.push(`ID ${idStr}: duplicate entry requires_wudu (${item.requires_wudu}) diverges from canonical ID ${item.canonical_id} (${target.requires_wudu})`);
        }
      }
    } else if (item.schedule_mode === "excluded") {
      errors.push(`ID ${idStr}: schedule_mode='excluded' requires a valid canonical_id (non-duplicate entries must not be excluded)`);
    }

    if (w.phase !== undefined && !VALID_PHASES.has(w.phase)) {
      errors.push(`ID ${idStr}: invalid phase ${JSON.stringify(w.phase)}`);
    }
    if (w.is_eve !== undefined && typeof w.is_eve !== "boolean") {
      errors.push(`ID ${idStr}: is_eve must be boolean`);
    }
    if (w.include_eve !== undefined && typeof w.include_eve !== "boolean") {
      errors.push(`ID ${idStr}: include_eve must be boolean`);
    }
    if (w.is_eve === true && w.include_eve === true) {
      errors.push(`ID ${idStr}: cannot set both is_eve=true and include_eve=true`);
    }

    if (w.recurrence !== "anytime") {
      if (!VALID_ANCHORS.has(w.start_anchor)) {
        errors.push(`ID ${idStr}: invalid start_anchor ${JSON.stringify(w.start_anchor)} for recurrence '${w.recurrence}'`);
      }
      if (!VALID_ANCHORS.has(w.end_anchor)) {
        errors.push(`ID ${idStr}: invalid end_anchor ${JSON.stringify(w.end_anchor)} for recurrence '${w.recurrence}'`);
      }
      if (w.start_offset_mins !== undefined && !Number.isFinite(w.start_offset_mins)) {
        errors.push(`ID ${idStr}: start_offset_mins must be a finite number`);
      }
      if (w.end_offset_mins !== undefined && !Number.isFinite(w.end_offset_mins)) {
        errors.push(`ID ${idStr}: end_offset_mins must be a finite number`);
      }
    }

    if (w.recurrence === "weekly") {
      if (!Array.isArray(w.weekdays) || w.weekdays.length === 0) {
        errors.push(`ID ${idStr}: weekly recurrence requires non-empty weekdays[]`);
      } else {
        for (const d of w.weekdays) {
          if (!Number.isInteger(d) || d < 0 || d > 6) {
            errors.push(`ID ${idStr}: invalid weekday ${JSON.stringify(d)}`);
          }
        }
      }
    }

    if (w.prayer_triggers !== undefined) {
      if (!Array.isArray(w.prayer_triggers) || w.prayer_triggers.length === 0) {
        errors.push(`ID ${idStr}: prayer_triggers must be a non-empty array when present`);
      } else {
        for (const t of w.prayer_triggers) {
          if (!VALID_PRAYER_TRIGGERS.has(t)) {
            errors.push(`ID ${idStr}: invalid prayer_trigger ${JSON.stringify(t)}`);
          }
        }
      }
    }
    if (w.trigger_position !== undefined && !VALID_TRIGGER_POSITIONS.has(w.trigger_position)) {
      errors.push(`ID ${idStr}: invalid trigger_position ${JSON.stringify(w.trigger_position)}`);
    }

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
          if (!validMonth || !validDay) {
            errors.push(`ID ${idStr}: eve_dates[${i}] must specify valid hijri_month (1..12) and hijri_day (1..30) or hijri_last_day=true (got ${JSON.stringify(spec)})`);
          }
        }
      }
      if (w.phase !== "both") {
        errors.push(`ID ${idStr}: eve_dates requires phase='both' (got ${JSON.stringify(w.phase)})`);
      }
    }

    // Cross-check is_eve / include_eve flags and schedule parity against calendar_schedule.json
    const schedRules = schedule?.[idStr];
    if (
      item.entry_kind === "practice" &&
      item.schedule_mode !== "excluded" &&
      (w.recurrence === "annual" || w.recurrence === "monthly" || w.recurrence === "weekly")
    ) {
      if (!Array.isArray(schedRules) || schedRules.length === 0) {
        errors.push(`ID ${idStr}: non-excluded ${w.recurrence} practice in timing_windows.json lacks a matching entry in data/calendar_schedule.json`);
      }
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
        if (!Array.isArray(w.eve_dates) || w.eve_dates.length === 0) {
          errors.push(`ID ${idStr}: mixed-phase schedule (phase='both' with daytime and is_eve=true rules) requires non-empty eve_dates[]`);
        }
      } else {
        if (Boolean(w.is_eve) !== schedIsEve) {
          errors.push(`ID ${idStr}: timing_windows.is_eve (${Boolean(w.is_eve)}) diverges from calendar_schedule.json (${schedIsEve})`);
        }
        if (Boolean(w.include_eve) !== schedIncEve) {
          errors.push(`ID ${idStr}: timing_windows.include_eve (${Boolean(w.include_eve)}) diverges from calendar_schedule.json (${schedIncEve})`);
        }
        if (Array.isArray(w.eve_dates) && w.eve_dates.length > 0) {
          errors.push(`ID ${idStr}: timing_windows.eve_dates requires mixed-phase calendar_schedule.json rules (both daytime and is_eve=true rules)`);
        }
      }
      const hasWeekdayRule = schedRules.some(r => r && r.type === "weekday");
      if (hasWeekdayRule) {
        const hasWeekdayTimingMeta =
          w.recurrence === "weekly" ||
          (Array.isArray(w.weekdays) && w.weekdays.length > 0) ||
          (Array.isArray(w.windows) && w.windows.some(sw => sw && Array.isArray(sw.weekdays) && sw.weekdays.length > 0));
        if (!hasWeekdayTimingMeta) {
          errors.push(`ID ${idStr}: calendar_schedule.json contains a weekday rule but timing_windows.json lacks matching weekday timing metadata`);
        }
      }
    }

    // Anchor-phase consistency
    if (w.is_eve === true && w.start_anchor === "sunrise" && w.end_anchor === "sunset") {
      errors.push(`ID ${idStr}: is_eve=true contradicts daytime sunrise->sunset anchors`);
    }
    if (w.is_eve === true && w.start_anchor === "sunset" && w.end_anchor === "next_fajr" && item.schedule_anchor === "isha") {
      errors.push(`ID ${idStr}: nocturnal sunset->next_fajr item has stale schedule_anchor='isha' (expected 'layl')`);
    }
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
      if (w.phase !== "both") {
        errors.push(`ID ${idStr}: include_eve=true requires phase='both' (got ${JSON.stringify(w.phase)})`);
      }
      if (!Array.isArray(w.windows) || w.windows.length < 2) {
        errors.push(`ID ${idStr}: include_eve=true requires dual phase-tagged windows[] ('night' and 'day')`);
      }
    }
    if (w.phase === "both") {
      if (!Array.isArray(w.windows) || w.windows.length < 2) {
        errors.push(`ID ${idStr}: phase='both' requires dual phase-tagged windows[] ('night' and 'day')`);
      } else {
        const hasNight = w.windows.some(sw => sw && sw.phase === "night");
        const hasDay = w.windows.some(sw => sw && sw.phase === "day");
        if (!hasNight || !hasDay) {
          errors.push(`ID ${idStr}: phase='both' windows[] must include both 'night' and 'day' entries`);
        }
      }
    }

    // Annual label_ar phase contradiction & canonical derivation parity checks
    if (w.recurrence === "annual" && typeof w.label_ar === "string") {
      const isEve = w.is_eve === true;
      const incEve = w.include_eve === true;
      const hasMixedEveDates = w.phase === "both" && Array.isArray(w.eve_dates) && w.eve_dates.length > 0;
      if (!isEve && !incEve && !hasMixedEveDates && NIGHT_WORDING_RE.test(w.label_ar)) {
        errors.push(`ID ${idStr}: daytime-only annual label_ar contains nocturnal wording: ${JSON.stringify(w.label_ar)}`);
      }
      if (hasMixedEveDates && (!NIGHT_WORDING_RE.test(w.label_ar) || !DAY_WORDING_RE.test(w.label_ar))) {
        errors.push(`ID ${idStr}: mixed-phase annual label_ar must mention both daytime and eve wording: ${JSON.stringify(w.label_ar)}`);
      }
      if (isEve && DAY_WORDING_RE.test(w.label_ar)) {
        errors.push(`ID ${idStr}: eve-only annual label_ar contains daytime wording: ${JSON.stringify(w.label_ar)}`);
      }
      if (isEve && w.start_anchor === "last_third" && w.end_anchor === "next_fajr" && !/(?:أسحار|سحر)/.test(w.label_ar)) {
        errors.push(`ID ${idStr}: sahar (last_third->next_fajr) label_ar must indicate sahar: ${JSON.stringify(w.label_ar)}`);
      }
      try {
        const expectedLabel = deriveAnnualLabelAr(w, w.label_ar);
        if (w.label_ar !== expectedLabel) {
          errors.push(`ID ${idStr}: annual label_ar diverges from canonical derivation: expected ${JSON.stringify(expectedLabel)}, got ${JSON.stringify(w.label_ar)}`);
        }
      } catch (err) {
        errors.push(`ID ${idStr}: failed to derive annual label_ar: ${err.message}`);
      }
    }

    // Reject raw UI execution_window.label_ar badge leaks embedded inside guide.performance prose
    if (item.guide && typeof item.guide.performance === "string") {
      const perf = item.guide.performance;
      const embeddedSpans = extractEmbeddedAnnualTimingSpans(perf);
      if (embeddedSpans.length > 0) {
        errors.push(`ID ${idStr}: guide.performance must not embed raw annual timing badge (${JSON.stringify(embeddedSpans[0].label)})`);
      }
      if (typeof w.label_ar === "string" && w.label_ar && perf.includes(`(${w.label_ar})`)) {
        errors.push(`ID ${idStr}: guide.performance must not embed raw execution_window.label_ar (${JSON.stringify(w.label_ar)})`);
      }
      const badgeLeakMatch = perf.match(EMBEDDED_UI_BADGE_LEAK_RE);
      if (badgeLeakMatch) {
        errors.push(`ID ${idStr}: guide.performance contains raw timing badge leak ${JSON.stringify(badgeLeakMatch[0])}`);
      }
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
        if (w.recurrence === "anytime") {
          errors.push(`ID ${idStr}: post-obligatory-prayer practice cannot use recurrence='anytime'`);
        }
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
          if (w.include_eve !== true) {
            errors.push(`ID ${idStr}: monthly/multi-day post-obligatory-prayer practice requires include_eve=true`);
          }
          if (w.phase !== "both") {
            errors.push(`ID ${idStr}: monthly/multi-day post-obligatory-prayer practice requires phase='both' (got ${JSON.stringify(w.phase)})`);
          }
          const hasNightWindow = Array.isArray(w.windows) && w.windows.some(sw => sw && sw.phase === "night");
          const hasDayWindow = Array.isArray(w.windows) && w.windows.some(sw => sw && sw.phase === "day");
          if (!hasNightWindow || !hasDayWindow) {
            errors.push(`ID ${idStr}: monthly/multi-day post-obligatory-prayer practice requires dual phase-tagged windows[] ('night' and 'day')`);
          }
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

  // Canonical occasion schedule & trigger-aware label regression checks
  const ew51 = timing["51"];
  const has51Shaban15 = Array.isArray(ew51?.dates) && ew51.dates.some(d => d && d.hijri_month === 8 && d.hijri_day === 15);
  if (!ew51 || ew51.is_eve !== true || !ew51.label_ar.includes("ليلة الجمعة") || !ew51.label_ar.includes("شعبان") || !has51Shaban15) {
    errors.push(`ID 51 (Dua Kumayl): label_ar must name Friday eve & 15 Sha'ban eve and execution_window.dates must include 8-15 (got ${JSON.stringify(ew51)})`);
  }
  const ew304 = timing["304"];
  const has304Dates = Array.isArray(ew304?.dates) &&
    ew304.dates.some(d => d && d.hijri_month === 10 && d.hijri_day === 1) &&
    ew304.dates.some(d => d && d.hijri_month === 12 && Array.isArray(d.hijri_days) && d.hijri_days.includes(10) && d.hijri_days.includes(18));
  if (
    !ew304 ||
    ew304.is_eve !== false ||
    !ew304.label_ar.includes("الجمعة") ||
    !ew304.label_ar.includes("الفطر") ||
    !ew304.label_ar.includes("الأضحى") ||
    !ew304.label_ar.includes("الغدير") ||
    !has304Dates
  ) {
    errors.push(`ID 304 (Dua al-Nudbah): label_ar must name Friday & the three Eids and execution_window.dates must include 10-1, 12-10, 12-18 (got ${JSON.stringify(ew304)})`);
  }
  const ew52 = timing["52"];
  if (!ew52 || ew52.recurrence !== "daily" || !Array.isArray(ew52.windows) || ew52.windows.length < 2) {
    errors.push("ID 52 (Dua al-Asharat): must have daily recurrence with morning and evening windows[]");
  }
  const ew56 = timing["56"];
  if (
    !ew56 ||
    ew56.recurrence !== "annual" ||
    ew56.hijri_month !== 9 ||
    ew56.hijri_day_range?.start !== 13 ||
    ew56.hijri_day_range?.end !== 15 ||
    ew56.include_eve !== true
  ) {
    errors.push("ID 56 (Dua al-Mujir): must have annual 13-15 Ramadan (day and eve) execution_window");
  }
  const ew58 = timing["58"];
  if (
    !ew58 ||
    ew58.recurrence !== "annual" ||
    ew58.hijri_month !== 9 ||
    JSON.stringify(ew58.hijri_days) !== "[19,21,23]" ||
    ew58.is_eve !== true
  ) {
    errors.push("ID 58 (Dua al-Jawshan al-Kabir): must have annual 19, 21, 23 Ramadan eves execution_window");
  }
  for (const postPrayerId of ["104", "131", "132", "133", "134"]) {
    const ew = timing[postPrayerId];
    if (!ew || !ew.label_ar.includes("بعد كل صلاة مفروضة")) {
      errors.push(`ID ${postPrayerId}: annual post-prayer label_ar must include "(بعد كل صلاة مفروضة)" (got ${JSON.stringify(ew?.label_ar)})`);
    }
  }
  const ew150 = timing["150"];
  if (!ew150 || !ew150.label_ar.includes("بعد صلاة المغرب")) {
    errors.push(`ID 150: annual post-Maghrib label_ar must include "(بعد صلاة المغرب)" (got ${JSON.stringify(ew150?.label_ar)})`);
  }
  for (const item of full) {
    if (item.entry_kind === "reference_note") {
      const ew = timing[String(item.id)];
      if (!ew || ew.recurrence !== "anytime") {
        errors.push(`ID ${item.id} (reference_note): must have execution_window.recurrence === "anytime" (got ${JSON.stringify(ew?.recurrence)})`);
      }
      if (item.calendar_rules !== undefined) {
        errors.push(`ID ${item.id} (reference_note): must not have calendar_rules`);
      }
    }
  }
  const item211 = full.find(x => x.id === 211);
  const ew211 = timing["211"];
  const cr211 = Array.isArray(item211?.calendar_rules) ? item211.calendar_rules[0] : null;
  if (
    !item211 ||
    item211.entry_kind !== "practice" ||
    item211.temporal !== "سنوي / أشهر محددة" ||
    item211.subtemporal !== "السنة الشمسية" ||
    !cr211 ||
    cr211.type !== "solar_date" ||
    cr211.start_month !== 4 ||
    cr211.start_day !== 14 ||
    cr211.end_month !== 5 ||
    cr211.end_day !== 13 ||
    !ew211 ||
    ew211.recurrence !== "annual" ||
    ew211.solar_month !== 4 ||
    ew211.solar_range?.start_month !== 4 ||
    ew211.solar_range?.start_day !== 14 ||
    ew211.solar_range?.end_month !== 5 ||
    ew211.solar_range?.end_day !== 13 ||
    ew211.start_anchor !== "sunrise" ||
    ew211.end_anchor !== "sunset"
  ) {
    errors.push(`ID 211 (Nisan water practice): must be annual solar_range 4-14..5-13 with matching calendar_rules (got kind=${JSON.stringify(item211?.entry_kind)}, ew=${JSON.stringify(ew211)}, cr=${JSON.stringify(item211?.calendar_rules)})`);
  }

  // Targeted regression checks for ID 182 (1–9 Dhu al-Hijjah dual after-Fajr & before-Maghrib windows)
  // and virtue essays IDs 39, 391, 396–400, 412, 425 (reclassified to reference_note / anytime)
  const ew182 = timing["182"];
  const w182 = Array.isArray(ew182?.windows) ? ew182.windows : [];
  const has182FajrWin = w182.some(
    sw => sw && sw.start_anchor === "fajr" && sw.end_anchor === "sunrise" && sw.start_offset_mins === 15 && sw.end_offset_mins === 0
  );
  const has182PreMaghribWin = w182.some(
    sw => sw && sw.start_anchor === "sunset" && sw.end_anchor === "maghrib" && sw.start_offset_mins === -15 && sw.end_offset_mins === 0
  );
  if (
    !ew182 ||
    ew182.recurrence !== "annual" ||
    ew182.hijri_month !== 12 ||
    ew182.hijri_day_range?.start !== 1 ||
    ew182.hijri_day_range?.end !== 9 ||
    ew182.is_eve !== false ||
    ew182.start_anchor !== "fajr" ||
    ew182.end_anchor !== "sunset" ||
    ew182.label_ar !== "سنوي • من 1 إلى 9 ذي الحجة" ||
    w182.length !== 2 ||
    !has182FajrWin ||
    !has182PreMaghribWin
  ) {
    errors.push(`ID 182 (1-9 Dhu al-Hijjah Imam al-Sadiq dua): expected fajr->sunset with dual after-Fajr (+15m) & before-Maghrib (-15m) windows (got ${JSON.stringify(ew182)})`);
  }
  if (ANNUAL_PRAYER_WINDOW_TITLE_RE.test(fullById.get("182")?.title || "")) {
    errors.push("ID 182 title ('إلى عصر يوم عرفة') must not match ANNUAL_PRAYER_WINDOW_TITLE_RE");
  }
  for (const refVirtueId of [39, 391, 396, 397, 398, 399, 400, 412, 425]) {
    const refItem = fullById.get(String(refVirtueId));
    const refEw = timing[String(refVirtueId)];
    if (
      !refItem ||
      refItem.entry_kind !== "reference_note" ||
      !refEw ||
      refEw.recurrence !== "anytime" ||
      refEw.prayer_triggers !== undefined ||
      refEw.trigger_position !== undefined ||
      refEw.windows !== undefined
    ) {
      errors.push(
        `ID ${refVirtueId} (virtue reference_note): must remain entry_kind="reference_note" with recurrence="anytime" and no narrow windows or prayer_triggers (got kind=${JSON.stringify(refItem?.entry_kind)}, ew=${JSON.stringify(refEw)})`
      );
    }
  }

  // Wave 7 canonical regression checks: ID 503 (Salat al-Wasiyyah daily Maghrib->Isha),
  // ID 134 (Dua al-Hajj dual-phase Ramadan post-prayer), and ID 121 (Al-Munajat al-Sha'baniyyah dual-phase)
  const item503 = fullById.get("503");
  const ew503 = timing["503"];
  if (
    !item503 ||
    item503.temporal !== "يومي / أوقات اليوم" ||
    item503.schedule_mode !== "timed" ||
    item503.schedule_anchor !== "maghrib" ||
    !ew503 ||
    ew503.recurrence !== "daily" ||
    ew503.start_anchor !== "maghrib" ||
    ew503.end_anchor !== "isha" ||
    !Array.isArray(ew503.prayer_triggers) ||
    !ew503.prayer_triggers.includes("maghrib")
  ) {
    errors.push(
      `ID 503 (Salat al-Wasiyyah): expected daily timed maghrib->isha schedule with prayer_triggers=['maghrib'] (got temporal=${JSON.stringify(item503?.temporal)}, mode=${JSON.stringify(item503?.schedule_mode)}, anchor=${JSON.stringify(item503?.schedule_anchor)}, ew=${JSON.stringify(ew503)})`
    );
  }
  const ew121 = timing["121"];
  const w121 = Array.isArray(ew121?.windows) ? ew121.windows : [];
  const has121Night = w121.some(sw => sw && sw.phase === "night" && sw.start_anchor === "sunset" && sw.end_anchor === "next_fajr");
  const has121Day = w121.some(sw => sw && sw.phase === "day" && sw.start_anchor === "fajr" && sw.end_anchor === "sunset");
  if (
    !ew121 ||
    ew121.recurrence !== "annual" ||
    ew121.hijri_month !== 8 ||
    ew121.all_month !== true ||
    ew121.include_eve !== true ||
    ew121.phase !== "both" ||
    !has121Night ||
    !has121Day
  ) {
    errors.push(
      `ID 121 (Al-Munajat al-Sha'baniyyah): expected annual all-month Sha'ban with include_eve=true, phase='both', and dual night/day windows (got ${JSON.stringify(ew121)})`
    );
  }

  // Wave 9 canonical regression checks:
  // ID 120 (Shaban Salawat): all Shaban days (dhuhr->sunset) + 15 Shaban eve (sunset->next_fajr), without include_eve
  const ew120 = timing["120"];
  const w120 = Array.isArray(ew120?.windows) ? ew120.windows : [];
  const has120Night = w120.some(sw => sw && sw.phase === "night" && sw.start_anchor === "sunset" && sw.end_anchor === "next_fajr");
  const has120Day = w120.some(sw => sw && sw.phase === "day" && sw.start_anchor === "dhuhr" && sw.end_anchor === "sunset");
  const has120EveDate15 = Array.isArray(ew120?.eve_dates) && ew120.eve_dates.some(d => d && d.hijri_month === 8 && d.hijri_day === 15);
  const sched120 = Array.isArray(schedule?.["120"]) ? schedule["120"] : [];
  const has120MonthRule = sched120.some(r => r && r.type === "hijri_month" && r.month === 8 && r.is_eve !== true && r.include_eve !== true);
  const has120Eve15Rule = sched120.some(r => r && r.type === "hijri_date" && r.month === 8 && Array.isArray(r.days) && r.days.includes(15) && r.is_eve === true);
  if (
    !ew120 ||
    ew120.recurrence !== "annual" ||
    ew120.hijri_month !== 8 ||
    ew120.all_month !== true ||
    ew120.phase !== "both" ||
    ew120.is_eve !== false ||
    ew120.include_eve === true ||
    !has120EveDate15 ||
    !has120Night ||
    !has120Day ||
    ew120.label_ar !== "سنوي • طوال أيام شهر شعبان وليلة 15 شعبان" ||
    !has120MonthRule ||
    !has120Eve15Rule
  ) {
    errors.push(
      `ID 120 (Shaban Salawat): expected mixed-phase annual Sha'ban (all-month daytime dhuhr->sunset + 15 Sha'ban eve sunset->next_fajr, is_eve=false, no include_eve) (got ew=${JSON.stringify(ew120)}, rules=${JSON.stringify(sched120)})`
    );
  }

  // ID 143 (duplicate Dua Abi Hamzah): excluded canonical duplicate preserving Ramadan Sahar timing parity with ID 142
  const item143 = fullById.get("143");
  const ew142 = timing["142"];
  const ew143 = timing["143"];
  if (
    !item143 ||
    item143.schedule_mode !== "excluded" ||
    item143.canonical_id !== 142 ||
    item143.calendar_rules !== undefined ||
    item143.temporal !== "سنوي / أشهر محددة" ||
    item143.subtemporal !== "رمضان" ||
    schedule?.["143"] !== undefined ||
    !ew142 ||
    !ew143 ||
    ew143.recurrence !== "annual" ||
    ew143.start_anchor !== "last_third" ||
    ew143.end_anchor !== "next_fajr" ||
    JSON.stringify(ew143) !== JSON.stringify(ew142)
  ) {
    errors.push(
      `ID 143 (duplicate Dua Abi Hamzah): must remain schedule_mode='excluded', canonical_id=142, no calendar_rules, with Ramadan Sahar timing parity matching ID 142 (got temporal=${JSON.stringify(item143?.temporal)}, subtemporal=${JSON.stringify(item143?.subtemporal)}, mode=${JSON.stringify(item143?.schedule_mode)}, canonical_id=${JSON.stringify(item143?.canonical_id)}, ew=${JSON.stringify(ew143)})`
    );
  }

  // Wave 10/14/18/31 regression guards: ID 95 (Rajab daily tasbih practice, all-month Rajab anytime), IDs 419 & 420 post-prayer, ID 577 in-prayer ('during')
  const item95 = fullById.get("95");
  const ew95 = timing["95"];
  const hasRajabMonthRule95 = Array.isArray(item95?.calendar_rules) && item95.calendar_rules.some(r => r?.type === "hijri_month" && r.month === 7);
  if (
    !item95 ||
    item95.entry_kind !== "practice" ||
    item95.temporal !== "سنوي / أشهر محددة" ||
    item95.subtemporal !== "رجب" ||
    item95.schedule_mode !== "anytime" ||
    !hasRajabMonthRule95 ||
    !ew95 ||
    ew95.recurrence !== "annual" ||
    ew95.hijri_month !== 7 ||
    ew95.all_month !== true ||
    ew95.is_eve !== false ||
    ew95.start_anchor !== "sunrise" ||
    ew95.end_anchor !== "sunset"
  ) {
    errors.push(`ID 95 (Rajab daily tasbih practice): expected all-month Rajab anytime practice (got kind=${JSON.stringify(item95?.entry_kind)}, mode=${JSON.stringify(item95?.schedule_mode)}, rules=${JSON.stringify(item95?.calendar_rules)}, ew=${JSON.stringify(ew95)})`);
  }
  for (const postId of ["419", "420"]) {
    const it = fullById.get(postId);
    const ew = timing[postId];
    const hasAll5 = Array.isArray(ew?.prayer_triggers) && ALL_OBLIGATORY_PRAYERS.every(p => ew.prayer_triggers.includes(p));
    if (!it || it.schedule_mode !== "timed" || !ew || ew.recurrence !== "daily" || !hasAll5 || ew.trigger_position !== "after") {
      errors.push(`ID ${postId}: expected daily timed all-5-prayers post-prayer schedule (got mode=${JSON.stringify(it?.schedule_mode)}, ew=${JSON.stringify(ew)})`);
    }
  }
  const item577 = fullById.get("577");
  const ew577 = timing["577"];
  const has577All5 = Array.isArray(ew577?.prayer_triggers) && ALL_OBLIGATORY_PRAYERS.every(p => ew577.prayer_triggers.includes(p));
  if (
    !item577 ||
    item577.schedule_mode !== "timed" ||
    !ew577 ||
    ew577.recurrence !== "daily" ||
    !has577All5 ||
    ew577.trigger_position !== "during" ||
    ew577.start_anchor !== "fajr" ||
    ew577.end_anchor !== "isha"
  ) {
    errors.push(`ID 577 (in-sujood obligatory prayer dua): expected daily timed all-5-prayers with trigger_position='during' and fajr->isha (got mode=${JSON.stringify(item577?.schedule_mode)}, ew=${JSON.stringify(ew577)})`);
  }
  const item445 = fullById.get("445");
  const ew445 = timing["445"];
  if (
    !item445 ||
    item445.schedule_mode !== "timed" ||
    item445.schedule_anchor !== "layl" ||
    !ew445 ||
    ew445.recurrence !== "daily" ||
    ew445.start_anchor !== "midnight" ||
    ew445.end_anchor !== "next_fajr"
  ) {
    errors.push(`ID 445 (Salat al-Layl): expected daily timed layl midnight->next_fajr (got mode=${JSON.stringify(item445?.schedule_mode)}, anchor=${JSON.stringify(item445?.schedule_anchor)}, ew=${JSON.stringify(ew445)})`);
  }
  for (const dailyAnyId of ["466", "468"]) {
    const it = fullById.get(dailyAnyId);
    const ew = timing[dailyAnyId];
    if (
      !it ||
      it.schedule_mode !== "anytime" ||
      !ew ||
      ew.recurrence !== "daily" ||
      ew.start_anchor !== "fajr" ||
      ew.end_anchor !== "sunset"
    ) {
      errors.push(`ID ${dailyAnyId}: expected daily anytime fajr->sunset (got mode=${JSON.stringify(it?.schedule_mode)}, ew=${JSON.stringify(ew)})`);
    }
  }

  // Wave 11 PR A2: Regression checks for timed daily practices IDs 427, 429, and 542
  const item427 = fullById.get("427");
  const ew427 = timing["427"];
  const has427All5 = Array.isArray(ew427?.prayer_triggers) && ALL_OBLIGATORY_PRAYERS.every(p => ew427.prayer_triggers.includes(p));
  if (
    !item427 ||
    item427.temporal !== "يومي / أوقات اليوم" ||
    item427.schedule_mode !== "timed" ||
    item427.schedule_anchor !== "fajr" ||
    !ew427 ||
    ew427.recurrence !== "daily" ||
    !has427All5 ||
    ew427.trigger_position !== "after"
  ) {
    errors.push(`ID 427: expected daily timed all-5-prayers post-prayer schedule (got temporal=${JSON.stringify(item427?.temporal)}, mode=${JSON.stringify(item427?.schedule_mode)}, anchor=${JSON.stringify(item427?.schedule_anchor)}, ew=${JSON.stringify(ew427)})`);
  }
  for (const fmId of ["429"]) {
    const it = fullById.get(fmId);
    const ew = timing[fmId];
    const triggers = Array.isArray(ew?.prayer_triggers) ? ew.prayer_triggers : [];
    const hasFajrMaghrib = triggers.includes("fajr") && triggers.includes("maghrib") && triggers.length === 2;
    if (
      !it ||
      it.temporal !== "يومي / أوقات اليوم" ||
      it.schedule_mode !== "timed" ||
      it.schedule_anchor !== "fajr" ||
      !ew ||
      ew.recurrence !== "daily" ||
      !hasFajrMaghrib ||
      ew.trigger_position !== "after"
    ) {
      errors.push(`ID ${fmId}: expected daily timed fajr+maghrib post-prayer schedule (got temporal=${JSON.stringify(it?.temporal)}, mode=${JSON.stringify(it?.schedule_mode)}, anchor=${JSON.stringify(it?.schedule_anchor)}, ew=${JSON.stringify(ew)})`);
    }
  }

  // Purpose-specific & bedtime supplications moved out of prayer drawers into أعمال اليوم (daily anytime)
  for (const anyId of ["542", "561", "672", "674"]) {
    const anyItem = fullById.get(anyId);
    const anyEw = timing[anyId];
    if (
      !anyItem ||
      anyItem.schedule_mode !== "anytime" ||
      anyItem.schedule_anchor !== null ||
      !anyEw ||
      anyEw.recurrence !== "daily" ||
      (Array.isArray(anyEw.prayer_triggers) && anyEw.prayer_triggers.length > 0)
    ) {
      errors.push(
        `ID ${anyId}: expected daily anytime schedule in أعمال اليوم (got mode=${JSON.stringify(anyItem?.schedule_mode)}, anchor=${JSON.stringify(anyItem?.schedule_anchor)}, ew=${JSON.stringify(anyEw)})`
      );
    }
  }
  // أعمال لا تُجدوَل في صفحة الأوقات: آداب (405-407، صنف «تعلم») وملخصان أسبوعيان لا يُعرضان (480، 505)
  for (const offId of ["405", "406", "407", "480", "505"]) {
    const offItem = fullById.get(offId);
    const offEw = timing[offId];
    if (!offItem || offItem.schedule_mode || !offEw || offEw.recurrence !== "anytime") {
      errors.push(`ID ${offId}: must stay off the times page (recurrence='anytime' with no schedule_mode)`);
    }
  }
  // صلوات أيام الأسبوع المفردة (704-710): كل صلاة في يومها المحدد ضمن buckets.weekday و mafatih_home_index
  const weekdayPrayerExpectations = [
    ["704", 6], // السبت
    ["705", 0], // الأحد
    ["706", 1], // الاثنين
    ["707", 2], // الثلاثاء
    ["708", 3], // الأربعاء
    ["709", 4], // الخميس
    ["710", 5]  // الجمعة
  ];
  const weekdayBuckets = datasets?.buckets?.weekday ?? readJson("data/calendar_schedule.json")?.buckets?.weekday ?? {};
  for (const [wpId, expectedDow] of weekdayPrayerExpectations) {
    const wpItem = fullById.get(wpId);
    const wpEw = timing[wpId];
    const bucket = Array.isArray(weekdayBuckets[String(expectedDow)]?.daytime) ? weekdayBuckets[String(expectedDow)].daytime : [];
    if (
      !wpItem ||
      wpItem.schedule_mode !== "anytime" ||
      wpItem.schedule_anchor !== null ||
      !wpEw ||
      wpEw.recurrence !== "weekly" ||
      !Array.isArray(wpEw.weekdays) ||
      wpEw.weekdays.length !== 1 ||
      wpEw.weekdays[0] !== expectedDow ||
      !bucket.includes(Number(wpId))
    ) {
      errors.push(`ID ${wpId}: expected weekly weekday=${expectedDow} prayer in schedule and buckets.weekday[${expectedDow}]`);
    }
  }
  for (const [dupId, canonId] of [["20", "35"]]) {
    const dupItem = fullById.get(dupId);
    const dupEw = timing[dupId];
    const canonEw = timing[canonId];
    if (
      !dupItem ||
      dupItem.schedule_mode !== "excluded" ||
      dupItem.canonical_id !== Number(canonId) ||
      dupItem.calendar_rules !== undefined ||
      !dupEw ||
      !canonEw ||
      JSON.stringify(dupEw) !== JSON.stringify(canonEw)
    ) {
      errors.push(`ID ${dupId}: excluded duplicate must match canonical ID ${canonId} execution_window with no calendar_rules`);
    }
  }
  const item555 = fullById.get("555");
  const ew555 = timing["555"];
  if (
    !item555 ||
    item555.schedule_mode !== "excluded" ||
    item555.canonical_id !== 447 ||
    item555.calendar_rules !== undefined ||
    !ew555 ||
    ew555.recurrence !== "daily" ||
    ew555.start_anchor !== "fajr" ||
    ew555.end_anchor !== "sunrise" ||
    ew555.start_offset_mins !== 14 ||
    ew555.windows !== undefined
  ) {
    errors.push(`ID 555: excluded duplicate of ID 447 must keep single morning window (fajr +14m -> sunrise) with no dual windows[] (got ${JSON.stringify(ew555)})`);
  }
  const ew573 = timing["573"];
  if (
    !ew573 ||
    ew573.recurrence !== "daily" ||
    ew573.trigger_position !== "before" ||
    !Array.isArray(ew573.prayer_triggers) ||
    ew573.prayer_triggers.length !== 1 ||
    ew573.prayer_triggers[0] !== "dhuhr" ||
    ew573.start_offset_mins !== -5 ||
    ew573.end_offset_mins !== 20
  ) {
    errors.push(`ID 573: must use trigger_position='before' on dhuhr with Zawal offsets -5..+20m (got ${JSON.stringify(ew573)})`);
  }
  const ew125 = timing["125"];
  if (!ew125 || ew125.hijri_month !== 8 || ew125.hijri_day_range?.start !== 13 || ew125.hijri_day_range?.end !== 15 || ew125.is_eve !== true) {
    errors.push(`ID 125: must cover Sha'ban 13-15 eve (got ${JSON.stringify(ew125)})`);
  }
  const ew110 = timing["110"];
  if (!ew110 || ew110.hijri_month !== 7 || ew110.hijri_day_range?.start !== 13 || ew110.hijri_day_range?.end !== 15 || ew110.is_eve !== false) {
    errors.push(`ID 110: must cover Rajab 13-15 daytime (got ${JSON.stringify(ew110)})`);
  }
  const ew175 = timing["175"];
  if (!ew175 || ew175.hijri_month !== 9 || ew175.hijri_last_day !== true || ew175.hijri_day !== undefined || ew175.is_eve !== false) {
    errors.push(`ID 175: must use hijri_last_day=true for Ramadan (month 9) instead of hijri_day=30 (got ${JSON.stringify(ew175)})`);
  }
  const ew262 = timing["262"];
  if (!ew262 || ew262.hijri_month !== 12 || ew262.hijri_day !== 9 || ew262.include_eve !== true || ew262.phase !== "both") {
    errors.push(`ID 262: must set include_eve=true and phase='both' on 9 Dhu al-Hijjah (got ${JSON.stringify(ew262)})`);
  }

  return {
    name: "timing-windows",
    ok: errors.length === 0,
    errors,
    summary: `${Object.keys(timing).length} execution windows validated across schema and schedule eve flags`
  };
}

// === PART 2: Devotional Timing Accuracy & Runtime Behavior ===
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
      state.hijri = { year: 1447, month: 9, day: 21 };
      invalidateWorshipCache();
      const ramStations = buildWorshipStations(lastThirdPlus10);
      const ramCore = worshipCache.coreStations || [];
      const ramSahar = ramCore.find(s => s.id === "sahar");
      assert(
        ramSahar && lastThirdPlus10 >= ramSahar.time && lastThirdPlus10 <= ramSahar.endTime,
        "Fix 4: Ramadan sahar core station must be active during lastThirdOfTheNight"
      );
      const ramById = new Map(ramStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
      for (const id of [140, 141, 142, 144, 145]) {
        const st = ramById.get(id);
        assert(st && st.parentStationId === "sahar", `Fix 4: Ramadan last-third ID ${id} must parent to 'sahar' (got ${JSON.stringify(st?.parentStationId)})`);
      }

      // Fix 6: Default settings (showAsrFadila=false, showIshaOpt=false) do not shadow Asr/Isha windows
      const sumBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, new Date("2026-06-21T09:00:00Z"), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
      state.hijri = { year: 1448, month: 1, day: 6 };
      const checkParentAt = (ts, ids, expected, label) => {
        invalidateWorshipCache();
        const sts = buildWorshipStations(ts);
        const map = new Map(sts.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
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
      invalidateWorshipCache();
      const friDhuhrStations = buildWorshipStations(dhuhrPlus15);
      const friDhuhrById = new Map(friDhuhrStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
      for (const id of [37, 38, 52, 53]) {
        const st = friDhuhrById.get(id);
        const isActiveAtDhuhr = Boolean(st && st.time && st.endTime && dhuhrPlus15 >= st.time && dhuhrPlus15 <= st.endTime);
        assert(!isActiveAtDhuhr, `Fix 6b: Friday ID ${id} must be inactive at Dhuhr+15m under default settings (start=${st?.time?.toISOString()})`);
      }
      const st53 = friDhuhrById.get(53);
      assert(
        st53 &&
        Math.abs(st53.time.getTime() - (friBase.pt.sunset.getTime() - 60 * 60000)) <= 1000 &&
        Math.abs(st53.endTime.getTime() - friBase.pt.sunset.getTime()) <= 1000,
        `Fix 6b: ID 53 (Dua al-Simat) must span [sunset-60m, sunset] (got ${st53?.time?.toISOString()}..${st53?.endTime?.toISOString()})`
      );
      const asrPlus15 = new Date(friBase.pt.asr.getTime() + 15 * 60000);
      invalidateWorshipCache();
      const friAsrStations = buildWorshipStations(asrPlus15);
      const friAsrById = new Map(friAsrStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
      for (const id of [37, 38, 52]) {
        const st = friAsrById.get(id);
        assert(st && asrPlus15 >= st.time && asrPlus15 <= st.endTime, `Fix 6b: Friday ID ${id} must be active at astronomical Asr+15m`);
      }
      const maghribPlus20 = new Date(friBase.pt.maghrib.getTime() + 20 * 60000);
      invalidateWorshipCache();
      const friMagStations = buildWorshipStations(maghribPlus20);
      const friMagById = new Map(friMagStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
      for (const id of [444, 558, 559, 560, 561, 675, 696]) {
        const st = friMagById.get(id);
        const isActiveAtMag = Boolean(st && st.time && st.endTime && maghribPlus20 >= st.time && maghribPlus20 <= st.endTime);
        assert(!isActiveAtMag, `Fix 6b: Bedtime ID ${id} must be inactive at Maghrib+20m under default settings`);
      }
      const ishaPlus20 = new Date(friBase.pt.isha.getTime() + 20 * 60000);
      invalidateWorshipCache();
      const friIshaStations = buildWorshipStations(ishaPlus20);
      const friIshaById = new Map(friIshaStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
      for (const id of [444, 558, 559, 560, 561, 675, 696]) {
        const st = friIshaById.get(id);
        assert(st && st.untimed === true && st.parentStationId === "anytime_daily", `Fix 6b: Bedtime ID ${id} must live in أعمال اليوم (anytime_daily), not isha`);
      }

      // Fix 7: Upstream eve_deeds stays empty on ordinary nights while IDs 461 and 562 live in anytime_daily (أعمال اليوم)
      const ordBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, new Date("2026-07-21T09:00:00Z"), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
      const afterMid = new Date(ordBase.sunnah.middleOfTheNight.getTime() + 30 * 60000);
      state.hijri = { year: 1448, month: 2, day: 7 };
      invalidateWorshipCache();
      const ordStations = buildWorshipStations(afterMid);
      const st461 = ordStations.find(s => s.rawItem && s.rawItem.id === 461);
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
          assert(
            !visibleDeedIds.has(hiddenId) && !anytimeIds.has(hiddenId),
            `Fix 7 (${tc.label}): hidden night-prayer/nafila ID ${hiddenId} must not appear under DEFAULT_TIMER_FILTERS`
          );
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
                  assert(
                    comboCoreIds.has(stId),
                    `Fix 7 (${tc.label}): orphaned groupedMafatih key '${stId}' for filters ${JSON.stringify({ nightPrayer, nawafil, taqibat, adhkar })}`
                  );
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
    assert(
      AstroEngine.HighLatitudeRule.recommended({ latitude: 51.5074 }) === AstroEngine.HighLatitudeRule.TwilightAngle &&
      AstroEngine.HighLatitudeRule.recommended(59.9139) === AstroEngine.HighLatitudeRule.TwilightAngle &&
      AstroEngine.HighLatitudeRule.recommended({ latitude: 48.0 }) === AstroEngine.HighLatitudeRule.MiddleOfTheNight &&
      AstroEngine.HighLatitudeRule.recommended(BAGHDAD_COORDS.lat) === AstroEngine.HighLatitudeRule.MiddleOfTheNight,
      "Fix 5: HighLatitudeRule.recommended must return TwilightAngle above 48° and MiddleOfTheNight at <= 48°"
    );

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
      assert(
        s.sunnah.middleOfTheNight.getTime() === expectedMid && ishaToMidMin >= 30,
        `Fix 5 (${tc.name}): TwilightAngle summer solstice must keep ishaToMid >= 30m (got ${ishaToMidMin.toFixed(1)}m)`
      );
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
      assert(
        Number.isFinite(astroFajrH) && Math.abs(s.pt.fajr.getTime() - astroFajrMs) <= 1000,
        `Fix 5 (${tc.name}): finite astronomical 16-deg Fajr must be preserved (expected ${new Date(astroFajrMs).toISOString()}, got ${s.pt.fajr.toISOString()})`
      );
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
      assert(
        maxJump <= 5,
        `Fix 5 (${city.name}): day-over-day TwilightAngle Fajr/Isha transition must stay <= 5m (got ${maxJump.toFixed(2)}m)`
      );
    }
  }

  // 8. Ramadan next-day & pre-Fajr Sahar alerts align with lastThirdOfTheNight (Najaf 1447) + month boundaries
  {
    const { buildSwSchedulePayload } = await import("../../assets/js/alert-sync.js");
    const NAJAF_COORDS = { lat: 32.0, lng: 44.336 };
    const NAJAF_TZ = "Asia/Baghdad";
    const alertPrefs = { enabled: true, extraStations: true, preAlertMinutes: 0 };
    withFullCatalogWorshipEnv(
      {
        datasets: catalogDs,
        coords: NAJAF_COORDS,
        location: { lat: NAJAF_COORDS.lat, lng: NAJAF_COORDS.lng, cityAr: "النجف الأشرف", countryAr: "العراق", tz: NAJAF_TZ, source: "manual" },
        cityTimeZone: NAJAF_TZ,
        calcSettings: { ...DEFAULT_CALC_SETTINGS },
        stateOverrides: {
          alertPrefs,
          hijriOffset: 0
        },
        stateKeys: ["hijri", "hijriOffset"]
      },
      () => {
        const getPayloadFor = (isoStr, hijri, offset = 0) => {
          state.hijri = hijri;
          state.hijriOffset = offset;
          invalidateWorshipCache();
          const now = new Date(isoStr);
          const stations = buildWorshipStations(now);
          const core = worshipCache.coreStations || stations.filter(s => s && s.isCore);
          return buildSwSchedulePayload(now, core);
        };

        // 11 Ramadan 1447 (2026-02-28) pre-Fajr & daytime: both 2026-02-28-sahar and 2026-03-01-sahar align with lastThirdOfTheNight (< 2m day-over-day delta)
        const baseFeb28 = PrayerTiming.computePrayerTimes(NAJAF_COORDS, { year: 2026, month: 2, day: 28 }, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: NAJAF_TZ });
        const baseMar01 = PrayerTiming.computePrayerTimes(NAJAF_COORDS, { year: 2026, month: 3, day: 1 }, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: NAJAF_TZ });
        const preFajrPayload = getPayloadFor("2026-02-28T00:30:00+03:00", { year: 1447, month: 9, day: 11 });
        const sahar28 = preFajrPayload.stations.find(s => s.tag === "2026-02-28-sahar");
        const sahar01 = preFajrPayload.stations.find(s => s.tag === "2026-03-01-sahar");
        assert(
          sahar28 && Math.abs(sahar28.timeMs - baseFeb28.sunnah.lastThirdOfTheNight.getTime()) <= 1000,
          `Fix 8: 2026-02-28-sahar must align with lastThirdOfTheNight (expected ${baseFeb28.sunnah.lastThirdOfTheNight.toISOString()}, got ${sahar28 ? new Date(sahar28.timeMs).toISOString() : "missing"})`
        );
        assert(
          sahar01 && Math.abs(sahar01.timeMs - baseMar01.sunnah.lastThirdOfTheNight.getTime()) <= 1000,
          `Fix 8: 2026-03-01-sahar must align with lastThirdOfTheNight (expected ${baseMar01.sunnah.lastThirdOfTheNight.toISOString()}, got ${sahar01 ? new Date(sahar01.timeMs).toISOString() : "missing"})`
        );
        const dayOverDayDeltaMin = Math.abs((sahar01.timeMs - sahar28.timeMs) - 86400000) / 60000;
        assert(
          dayOverDayDeltaMin < 2,
          `Fix 8: 2026-02-28-sahar -> 2026-03-01-sahar day-over-day delta must be < 2m (got ${dayOverDayDeltaMin.toFixed(2)}m)`
        );

        // Boundary 1: 29 Sha'ban 1447 (2026-02-17) evening is 1 Ramadan night -> 2026-02-17-sahar aligns with lastThirdOfTheNight
        const baseFeb17 = PrayerTiming.computePrayerTimes(NAJAF_COORDS, { year: 2026, month: 2, day: 17 }, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: NAJAF_TZ });
        const shaban29Payload = getPayloadFor("2026-02-17T01:00:00+03:00", { year: 1447, month: 8, day: 29 });
        const saharRam1 = shaban29Payload.stations.find(s => s.tag === "2026-02-17-sahar");
        assert(
          saharRam1 && Math.abs(saharRam1.timeMs - baseFeb17.sunnah.lastThirdOfTheNight.getTime()) <= 1000,
          `Fix 8: 29 Sha'ban -> 1 Ramadan boundary (2026-02-17-sahar) must align with lastThirdOfTheNight`
        );

        // Boundary 2: 29 Ramadan -> 30 Ramadan (2026-03-18-sahar = lastThird) vs 30 Ramadan -> 1 Shawwal (2026-03-19-sahar = nextFajr - 45m)
        const baseMar18 = PrayerTiming.computePrayerTimes(NAJAF_COORDS, { year: 2026, month: 3, day: 18 }, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: NAJAF_TZ });
        const baseMar19 = PrayerTiming.computePrayerTimes(NAJAF_COORDS, { year: 2026, month: 3, day: 19 }, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: NAJAF_TZ });
        const ram29Payload = getPayloadFor("2026-03-18T12:00:00+03:00", { year: 1447, month: 9, day: 29 });
        const saharRam30 = ram29Payload.stations.find(s => s.tag === "2026-03-18-sahar");
        const saharShawwal1 = ram29Payload.stations.find(s => s.tag === "2026-03-19-sahar");
        assert(
          saharRam30 && Math.abs(saharRam30.timeMs - baseMar18.sunnah.lastThirdOfTheNight.getTime()) <= 1000,
          "Fix 8: 29 Ramadan -> 30 Ramadan (2026-03-18-sahar) must align with lastThirdOfTheNight"
        );
        assert(
          saharShawwal1 && Math.abs(saharShawwal1.timeMs - (baseMar19.nextFajr.getTime() - 45 * 60000)) <= 1000,
          "Fix 8: 30 Ramadan -> 1 Shawwal (2026-03-19-sahar) must return to fajr - 45m"
        );

        // hijriOffset = +1 on 2026-03-18 shifts that night to 1 Shawwal -> fajr - 45m
        const offsetPayload = getPayloadFor("2026-03-18T01:00:00+03:00", { year: 1447, month: 9, day: 30 }, 1);
        const saharOffsetShawwal = offsetPayload.stations.find(s => s.tag === "2026-03-18-sahar");
        assert(
          saharOffsetShawwal && Math.abs(saharOffsetShawwal.timeMs - (baseMar18.nextFajr.getTime() - 45 * 60000)) <= 1000,
          "Fix 8: hijriOffset=+1 on 2026-03-18 must shift night to 1 Shawwal (fajr - 45m)"
        );

        // Fix 8b: Daytime (12:00+03:00) UI stations & SW payload on Ramadan boundaries match after-Maghrib Sahar within 1s
        const dayShaban29Payload = getPayloadFor("2026-02-17T12:00:00+03:00", { year: 1447, month: 8, day: 29 }, 0);
        const eveShaban29Payload = getPayloadFor("2026-02-17T19:00:00+03:00", { year: 1447, month: 8, day: 29 }, 0);
        const daySaharRam1 = dayShaban29Payload.stations.find(s => s.tag === "2026-02-17-sahar");
        const eveSaharRam1 = eveShaban29Payload.stations.find(s => s.tag === "2026-02-17-sahar");
        assert(
          daySaharRam1 && eveSaharRam1 && Math.abs(daySaharRam1.timeMs - eveSaharRam1.timeMs) <= 1000,
          `Fix 8b: Daytime 29 Sha'ban Sahar must match after-Maghrib Sahar (day=${daySaharRam1?.timeMs}, eve=${eveSaharRam1?.timeMs})`
        );

        const dayRam30Payload = getPayloadFor("2026-03-19T12:00:00+03:00", { year: 1447, month: 9, day: 30 }, 0);
        const eveRam30Payload = getPayloadFor("2026-03-19T19:00:00+03:00", { year: 1447, month: 9, day: 30 }, 0);
        const daySaharShw1 = dayRam30Payload.stations.find(s => s.tag === "2026-03-19-sahar");
        const eveSaharShw1 = eveRam30Payload.stations.find(s => s.tag === "2026-03-19-sahar");
        assert(
          daySaharShw1 && eveSaharShw1 &&
          Math.abs(daySaharShw1.timeMs - eveSaharShw1.timeMs) <= 1000 &&
          Math.abs(daySaharShw1.timeMs - (baseMar19.nextFajr.getTime() - 45 * 60000)) <= 1000,
          `Fix 8b: Daytime 30 Ramadan Sahar must match after-Maghrib Shawwal Sahar (day=${daySaharShw1?.timeMs}, eve=${eveSaharShw1?.timeMs})`
        );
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
          assert(
            payload && Array.isArray(payload.stations) && payload.stations.length > 0 && swMessages.some(m => m && m.type === "SYNC_PRAYER_SCHEDULE"),
            "Fix 9: triggerBackgroundAlertSync must lazy-load alert-sync.js through times.js coreHooks wrapper and post SYNC_PRAYER_SCHEDULE"
          );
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
          assert(
            swMessages.some(m => m && m.type === "SYNC_PRAYER_SCHEDULE"),
            "Fix 10: setHijriOffset must trigger forced SYNC_PRAYER_SCHEDULE even when renderWorshipTimes is unset"
          );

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
          assert(
            saharBefore && saharAfter &&
            saharBefore.timeMs !== saharAfter.timeMs &&
            Math.abs(saharAfter.timeMs - baseFeb17.sunnah.lastThirdOfTheNight.getTime()) <= 1000,
            `Fix 10: unforced syncScheduleToServiceWorker must invalidate preSig on hijriOffset change and rebuild 2026-02-17-sahar (before=${saharBefore?.timeMs}, after=${saharAfter?.timeMs})`
          );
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
      assert(
        Boolean(nafilaDhuhr && dhuhr) &&
        nafilaDhuhr.endTime.getTime() === dhuhr.endTime.getTime() &&
        baghJune15.pt.sunset.getTime() - nafilaDhuhr.endTime.getTime() === 10 * 60000,
        `Fix 12: nafila_dhuhr.endTime must equal dhuhr.endTime (10m before sunset), got nafila_dhuhr=${nafilaDhuhr?.endTime?.toISOString()} vs dhuhr=${dhuhr?.endTime?.toISOString()}`
      );
      const filtered = WorshipSchedule.filterWorshipSchedule(
        core,
        worshipCache.groupedMafatih,
        worshipCache.anytimeDeeds,
        state.timerFilters
      );
      const parts = WorshipSchedule.partitionStations(sunsetMinus5, filtered.coreStations);
      assert(
        parts.endedFixed.some(s => s.id === "nafila_dhuhr") &&
        !parts.activeNow.some(s => s.id === "nafila_dhuhr") &&
        parts.endedFixed.some(s => s.id === "dhuhr"),
        "Fix 12: at sunset minus 5m with nawafil enabled, partitionStations must place nafila_dhuhr and dhuhr in endedFixed (not activeNow)"
      );
    }
  );

  // 13. Hero station filter passes worshipCache.groupedMafatih (Ramadan sahar visible, eve_deeds excluded, non-Ramadan empty sahar hidden)
  {
    const timesSrc = readText("assets/js/pages/times.js");
    const heroFnMatch = timesSrc.match(/function updateHeroClock\([\s\S]*?\n\}/);
    assert(
      Boolean(heroFnMatch) &&
      heroFnMatch[0].includes("WorshipSchedule.filterWorshipSchedule(stations, worshipCache.groupedMafatih || null, [], state.timerFilters)") &&
      !heroFnMatch[0].includes("filterWorshipSchedule(stations, null,") &&
      !heroFnMatch[0].includes("new Map()"),
      "Fix 13: times.js updateHeroClock must pass worshipCache.groupedMafatih || null (not null or new Map()) to WorshipSchedule.filterWorshipSchedule"
    );

    const NAJAF_COORDS = { lat: 32.0, lng: 44.336 };
    const NAJAF_TZ = "Asia/Baghdad";
    withFullCatalogWorshipEnv(
      {
        datasets: catalogDs,
        coords: NAJAF_COORDS,
        location: { lat: NAJAF_COORDS.lat, lng: NAJAF_COORDS.lng, cityAr: "النجف الأشرف", countryAr: "العراق", tz: NAJAF_TZ, source: "manual" },
        cityTimeZone: NAJAF_TZ,
        calcSettings: { ...DEFAULT_CALC_SETTINGS },
        stateOverrides: {
          hijriOffset: 0,
          timerFilters: { ...WorshipSchedule.DEFAULT_TIMER_FILTERS }
        },
        stateKeys: ["hijri"]
      },
      () => {
        // 19 Ramadan 1447 night in Najaf: sahar has deeds and must remain Hero-eligible; eve_deeds stays heroEligible === false
        state.hijri = { year: 1447, month: 9, day: 19 };
        invalidateWorshipCache();
        const ramNight = new Date("2026-03-08T22:00:00+03:00");
        buildWorshipStations(ramNight);
        const ramCore = worshipCache.coreStations || [];
        const heroRes1 = WorshipSchedule.filterWorshipSchedule(ramCore, worshipCache.groupedMafatih || null, [], state.timerFilters);
        const heroRes2 = WorshipSchedule.filterWorshipSchedule(ramCore, worshipCache.groupedMafatih || null, [], state.timerFilters);
        assert(heroRes1 === heroRes2, "Fix 13: repeated Hero filterWorshipSchedule calls with worshipCache.groupedMafatih || null must hit cache");
        const ramSahar = heroRes1.coreStations.find(s => s.id === "sahar");
        assert(
          Boolean(ramSahar) && ramSahar.heroEligible !== false,
          "Fix 13: Ramadan 19 night Hero filter with worshipCache.groupedMafatih must retain Hero-eligible sahar station"
        );
        const ramEve = heroRes1.coreStations.find(s => s.id === "eve_deeds");
        assert(
          !ramEve || ramEve.heroEligible === false,
          "Fix 13: eve_deeds must remain excluded from Hero countdown (heroEligible === false)"
        );

        // Non-Ramadan night (15 Shawwal 1447): empty sahar must remain hidden
        state.hijri = { year: 1447, month: 10, day: 15 };
        invalidateWorshipCache();
        const shwNight = new Date("2026-04-03T22:00:00+03:00");
        buildWorshipStations(shwNight);
        const shwCore = worshipCache.coreStations || [];
        const shwHero = WorshipSchedule.filterWorshipSchedule(shwCore, worshipCache.groupedMafatih || null, [], state.timerFilters);
        assert(
          !shwHero.coreStations.some(s => s.id === "sahar"),
          "Fix 13: non-Ramadan empty sahar must remain hidden from Hero station list"
        );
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
      assert(
        defSig === "001110" && nullSig === defSig && emptySig === defSig,
        `Fix 14: getTimerFilterSig must normalize DEFAULT/null/{} to 6-bit '001110' (got def=${defSig}, null=${nullSig}, empty=${emptySig})`
      );
      assert(
        recOnSig !== defSig && recOnSig === "001111",
        `Fix 14: getTimerFilterSig must change when fastRecommended toggles (got ${recOnSig} vs ${defSig})`
      );
      assert(
        oblOffSig !== defSig && oblOffSig === "001100",
        `Fix 14: getTimerFilterSig must change when fastObligatory toggles (got ${oblOffSig} vs ${defSig})`
      );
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
        assert(
          WorshipSchedule.isTaqibatDeed(item) === false,
          `Fix 15: ID ${id} (${item.title}) must classify as non-taqibat (adhkar)`
        );
      }
    }
    for (const id of expectedTaqibatIds) {
      const item = homeById.get(id);
      assert(Boolean(item), `Fix 15: data/mafatih_home_index.json must contain ID ${id}`);
      if (item) {
        assert(
          WorshipSchedule.isTaqibatDeed(item) === true,
          `Fix 15: ID ${id} (${item.title}) must classify as taqibat`
        );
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
      assert(
        adhkarOnlyIds.has(id),
        `Fix 15: under { taqibat: false, adhkar: true }, ID ${id} must remain visible`
      );
    }
    for (const id of expectedTaqibatIds) {
      assert(
        !adhkarOnlyIds.has(id),
        `Fix 15: under { taqibat: false, adhkar: true }, ID ${id} must be hidden`
      );
    }

    const taqibatOnly = WorshipSchedule.filterWorshipSchedule(
      coreFixture,
      groupedFixture,
      anytimeFixture,
      { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nightPrayer: true, taqibat: true, adhkar: false }
    );
    const taqibatOnlyIds = collectVisibleIds(taqibatOnly);
    for (const id of expectedTaqibatIds) {
      assert(
        taqibatOnlyIds.has(id),
        `Fix 15: under { taqibat: true, adhkar: false }, ID ${id} must remain visible`
      );
    }
    for (const id of expectedNonTaqibatIds) {
      assert(
        !taqibatOnlyIds.has(id),
        `Fix 15: under { taqibat: true, adhkar: false }, ID ${id} must be hidden`
      );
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

export function validateAstroEngine() {
  const errors = [];
  let checks = 0;

  // 1. High-latitude solstices across Oslo, Reykjavik, Tromso, Ushuaia, London
  const highLatCities = [
    { name: "Oslo", lat: 59.9139, lng: 10.7522, tz: "Europe/Oslo" },
    { name: "Reykjavik", lat: 64.1466, lng: -21.9426, tz: "Atlantic/Reykjavik" },
    { name: "Tromso", lat: 69.6492, lng: 18.9553, tz: "Europe/Oslo" },
    { name: "Ushuaia", lat: -54.8019, lng: -68.303, tz: "America/Argentina/Ushuaia" },
    { name: "London", lat: 51.5074, lng: -0.1278, tz: "Europe/London" }
  ];
  const highLatDates = [
    { year: 2026, month: 6, day: 21 },
    { year: 2026, month: 12, day: 21 }
  ];
  const rules = [
    AstroEngine.HighLatitudeRule.MiddleOfTheNight,
    AstroEngine.HighLatitudeRule.SeventhOfTheNight,
    AstroEngine.HighLatitudeRule.TwilightAngle
  ];
  const methods = ["Jafari", "MuslimWorldLeague", "UmmAlQura", "Qatar"];

  for (const city of highLatCities) {
    for (const civil of highLatDates) {
      for (const rule of rules) {
        for (const method of methods) {
          checks++;
          const schedule = AstroEngine.computeDaySchedule(
            { lat: city.lat, lng: city.lng },
            civil,
            { method, highLatitudeRule: rule },
            { timeZone: city.tz }
          );
          const { pt, sunnah, nextFajr } = schedule;
          const label = `${city.name} ${civil.year}-${civil.month}-${civil.day} ${method}/${rule}`;
          const required = [
            pt.fajr, pt.sunrise, pt.dhuhr, pt.asr, pt.sunset, pt.maghrib, pt.isha,
            sunnah.start, sunnah.end, sunnah.middleOfTheNight, sunnah.lastThirdOfTheNight, nextFajr
          ];
          if (!required.every(isFiniteDate)) {
            errors.push(`${label}: non-finite date in schedule`);
            continue;
          }
          if (!(pt.fajr <= pt.sunrise && pt.sunrise < pt.dhuhr && pt.dhuhr < pt.asr && pt.asr < pt.sunset)) {
            errors.push(`${label}: daytime chronological order violated`);
          }
          if (!(pt.sunset <= pt.maghrib && pt.maghrib <= pt.isha && pt.isha < sunnah.middleOfTheNight)) {
            errors.push(
              `${label}: nocturnal order violated (sunset=${pt.sunset.toISOString()}, maghrib=${pt.maghrib.toISOString()}, isha=${pt.isha.toISOString()}, mid=${sunnah.middleOfTheNight.toISOString()})`
            );
          }
          // Verify PrayerTiming bucket 7 is reachable between pt.isha and sunnah.middleOfTheNight
          const probeMs = Math.floor((pt.isha.getTime() + sunnah.middleOfTheNight.getTime()) / 2);
          const bucket = PrayerTiming.getPrayerPeriodBucket(new Date(probeMs), schedule, { showIshaOpt: true });
          if (bucket !== 7) {
            errors.push(`${label}: expected bucket 7 between isha and middleOfTheNight, got ${bucket}`);
          }
        }
      }
    }
  }

  // 2. Smooth day-to-day twilight transitions (no overnight +146.6m jump in London/Oslo/Reykjavik/Ushuaia)
  const smoothWindows = [
    { name: "London", lat: 51.5074, lng: -0.1278, tz: "Europe/London", start: [2026, 5, 1], days: 90 },
    { name: "Oslo", lat: 59.9139, lng: 10.7522, tz: "Europe/Oslo", start: [2026, 4, 15], days: 90 },
    { name: "Reykjavik", lat: 64.1466, lng: -21.9426, tz: "Atlantic/Reykjavik", start: [2026, 4, 15], days: 90 },
    { name: "Ushuaia", lat: -54.8019, lng: -68.303, tz: "America/Argentina/Ushuaia", start: [2026, 11, 1], days: 75 }
  ];
  for (const w of smoothWindows) {
    let prevFajrTod = null;
    let prevIshaTod = null;
    for (let i = 0; i < w.days; i++) {
      checks++;
      const d = new Date(Date.UTC(w.start[0], w.start[1] - 1, w.start[2] + i));
      const civil = { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
      const s = AstroEngine.computeDaySchedule(
        { lat: w.lat, lng: w.lng },
        civil,
        { method: "Jafari", highLatitudeRule: "recommended" },
        { timeZone: w.tz }
      );
      const dayBase = Date.UTC(civil.year, civil.month - 1, civil.day);
      const fajrTod = (s.pt.fajr.getTime() - dayBase) / MS_MIN;
      const ishaTod = (s.pt.isha.getTime() - dayBase) / MS_MIN;
      // Under MiddleOfTheNight, finite astronomical twilight is preserved until cosH reaches -1,
      // which has a natural ~16-35m acos slope on the single white-night onset/end day, while
      // guarding against any discontinuous >40m (e.g. +146.6m) fallback jump.
      if (prevFajrTod !== null && Math.abs(fajrTod - prevFajrTod) > 40) {
        errors.push(`${w.name} ${civil.year}-${civil.month}-${civil.day}: Fajr jumped ${(fajrTod - prevFajrTod).toFixed(1)} min overnight`);
      }
      if (prevIshaTod !== null && Math.abs(ishaTod - prevIshaTod) > 40) {
        errors.push(`${w.name} ${civil.year}-${civil.month}-${civil.day}: Isha jumped ${(ishaTod - prevIshaTod).toFixed(1)} min overnight`);
      }
      prevFajrTod = fajrTod;
      prevIshaTod = ishaTod;
    }
  }

  // 3. Date-line timezone civil date anchoring (UTC+13 / UTC+14 negative-longitude + standard Pacific controls)
  const datelineZones = [
    { name: "Apia", lat: -13.8333, lng: -171.7518, tz: "Pacific/Apia" },
    { name: "Kiritimati", lat: 1.8721, lng: -157.4278, tz: "Pacific/Kiritimati" },
    { name: "Auckland", lat: -36.8485, lng: 174.7633, tz: "Pacific/Auckland" },
    { name: "Honolulu", lat: 21.3069, lng: -157.8583, tz: "Pacific/Honolulu" }
  ];
  const datelineDates = [
    { year: 2026, month: 1, day: 1 },
    { year: 2026, month: 6, day: 21 },
    { year: 2026, month: 12, day: 21 }
  ];
  for (const loc of datelineZones) {
    for (const civil of datelineDates) {
      checks++;
      const expectedKey = TzDate.formatCivilDateKey(civil.year, civil.month, civil.day);
      const s = AstroEngine.computeDaySchedule(
        { lat: loc.lat, lng: loc.lng },
        civil,
        { method: "Jafari" },
        { timeZone: loc.tz }
      );
      for (const field of ["sunrise", "dhuhr", "asr", "sunset"]) {
        const actualKey = TzDate.getCivilDateKey(s.pt[field], loc.tz);
        if (actualKey !== expectedKey) {
          errors.push(`${loc.name} (${loc.tz}) ${expectedKey}: ${field} landed on ${actualKey} instead of ${expectedKey}`);
        }
      }
    }
  }

  // 4. User minute adjustments & ishaInterval presets (UmmAlQura, Qatar)
  checks++;
  const meccaBase = AstroEngine.computeDaySchedule(
    { lat: 21.4225241, lng: 39.8261818 },
    { year: 2026, month: 6, day: 21 },
    { method: "Jafari" },
    { timeZone: "Asia/Riyadh" }
  );
  const meccaAdj = AstroEngine.computeDaySchedule(
    { lat: 21.4225241, lng: 39.8261818 },
    { year: 2026, month: 6, day: 21 },
    { method: "Jafari", adjustments: { fajr: -2, sunrise: 1, dhuhr: 3, asr: -1, maghrib: 2, isha: 4 } },
    { timeZone: "Asia/Riyadh" }
  );
  const expectedShifts = { fajr: -2, sunrise: 1, dhuhr: 3, asr: -1, maghrib: 2, isha: 4 };
  for (const [k, mins] of Object.entries(expectedShifts)) {
    const diff = (meccaAdj.pt[k].getTime() - meccaBase.pt[k].getTime()) / MS_MIN;
    if (diff !== mins) {
      errors.push(`Mecca adjustment ${k}: expected ${mins} min shift, got ${diff}`);
    }
  }

  for (const preset of ["UmmAlQura", "Qatar"]) {
    checks++;
    const s = AstroEngine.computeDaySchedule(
      { lat: 21.4225241, lng: 39.8261818 },
      { year: 2026, month: 6, day: 21 },
      { method: preset },
      { timeZone: "Asia/Riyadh" }
    );
    const intervalMin = (s.pt.isha.getTime() - s.pt.maghrib.getTime()) / MS_MIN;
    if (intervalMin !== 90) {
      errors.push(`${preset} ishaInterval: expected 90 min after maghrib, got ${intervalMin}`);
    }
  }

  // 5. Ja'fari sunset-to-next-Fajr computeNightBoundaries & computeQibla
  checks++;
  const expectedMid = Math.trunc(meccaBase.pt.sunset.getTime() + (meccaBase.nextFajr.getTime() - meccaBase.pt.sunset.getTime()) / 2);
  const expectedLastThird = Math.trunc(meccaBase.nextFajr.getTime() - (meccaBase.nextFajr.getTime() - meccaBase.pt.sunset.getTime()) / 3);
  if (
    meccaBase.sunnah.start.getTime() !== meccaBase.pt.sunset.getTime() ||
    meccaBase.sunnah.end.getTime() !== meccaBase.nextFajr.getTime() ||
    meccaBase.sunnah.middleOfTheNight.getTime() !== expectedMid ||
    meccaBase.sunnah.lastThirdOfTheNight.getTime() !== expectedLastThird
  ) {
    errors.push("Ja'fari computeNightBoundaries (sunset-to-next-Fajr) contract violated");
  }

  checks++;
  const qiblaLondon = AstroEngine.computeQibla(51.5074, -0.1278);
  if (!(qiblaLondon > 118 && qiblaLondon < 120)) {
    errors.push(`computeQibla(London) out of expected range: ${qiblaLondon}`);
  }

  // 6. Mid-latitude 0.0-second Meeus precision parity (reference epochs)
  const midLatRefs = [
    {
      name: "Mecca 2026-06-21 Jafari",
      lat: 21.4225241, lng: 39.8261818, tz: "Asia/Riyadh",
      civil: { year: 2026, month: 6, day: 21 }, method: "Jafari",
      expected: {
        fajr: 1782005059474, sunrise: 1782009557950, dhuhr: 1782033749974,
        asr: 1782045741478, sunset: 1782057941975, maghrib: 1782058998423, isha: 1782061824131
      }
    },
    {
      name: "Najaf 2026-03-20 Jafari",
      lat: 32.0, lng: 44.33, tz: "Asia/Baghdad",
      civil: { year: 2026, month: 3, day: 20 }, method: "Jafari",
      expected: {
        fajr: 1773971696710, sunrise: 1773976007386, dhuhr: 1773997810310,
        asr: 1774010250429, sunset: 1774019643162, maghrib: 1774020681858, isha: 1774023387283
      }
    },
    {
      name: "Tehran 2026-12-21 Tehran",
      lat: 35.6892, lng: 51.389, tz: "Asia/Tehran",
      civil: { year: 2026, month: 12, day: 21 }, method: "Tehran",
      expected: {
        fajr: 1797819007538, sunrise: 1797824412734, dhuhr: 1797841946323,
        asr: 1797851210520, sunset: 1797859479569, maghrib: 1797860698250, isha: 1797863736154
      }
    }
  ];
  for (const ref of midLatRefs) {
    checks++;
    const s = AstroEngine.computeDaySchedule(
      { lat: ref.lat, lng: ref.lng },
      ref.civil,
      { method: ref.method },
      { timeZone: ref.tz }
    );
    for (const [k, expectedMs] of Object.entries(ref.expected)) {
      const actualMs = s.pt[k].getTime();
      if (Math.abs(actualMs - expectedMs) > 0) {
        errors.push(`${ref.name} ${k}: expected ${expectedMs}ms, got ${actualMs}ms (delta ${actualMs - expectedMs}ms)`);
      }
    }
  }

  // 7. Summer Isha astronomical parity in mid-latitude cities (MiddleOfTheNight 0.5 portion)
  const summerIshaCities = [
    { name: "Zurich", lat: 47.3769, lng: 8.5417, tz: "Europe/Zurich" },
    { name: "Seattle", lat: 47.6062, lng: -122.3321, tz: "America/Los_Angeles" },
    { name: "Toronto", lat: 43.6532, lng: -79.3832, tz: "America/Toronto" },
    { name: "Milan", lat: 45.4642, lng: 9.19, tz: "Europe/Rome" }
  ];
  const summerSolstice = { year: 2026, month: 6, day: 21 };
  const solsticeDayStartMs = Date.UTC(2026, 5, 21);
  for (const city of summerIshaCities) {
    checks++;
    const s = AstroEngine.computeDaySchedule(
      { lat: city.lat, lng: city.lng },
      summerSolstice,
      { method: "Jafari", highLatitudeRule: "recommended" },
      { timeZone: city.tz }
    );
    const expectedIshaH = AstroEngine.solveAltitudeUtcHours(2026, 6, 21, city.lat, city.lng, -14, false);
    const expectedIshaMs = Math.trunc(solsticeDayStartMs + expectedIshaH * 3600000);
    const actualIshaMs = s.pt.isha.getTime();
    if (!Number.isFinite(expectedIshaH) || Math.abs(actualIshaMs - expectedIshaMs) > 1000) {
      errors.push(
        `${city.name} 2026-06-21 Jafari Isha parity failed: expected ${expectedIshaMs}ms, got ${actualIshaMs}ms (delta ${actualIshaMs - expectedIshaMs}ms)`
      );
    }
  }

  // 8. London 4.5-degree Maghrib astronomical parity on summer solstice
  checks++;
  const londonSummer = AstroEngine.computeDaySchedule(
    { lat: 51.5074, lng: -0.1278 },
    summerSolstice,
    { method: "Jafari", highLatitudeRule: "recommended" },
    { timeZone: "Europe/London" }
  );
  const expectedLondonMaghribH = AstroEngine.solveAltitudeUtcHours(2026, 6, 21, 51.5074, -0.1278, -4.5, false);
  const expectedLondonMaghribMs = Math.trunc(solsticeDayStartMs + expectedLondonMaghribH * 3600000);
  const actualLondonMaghribMs = londonSummer.pt.maghrib.getTime();
  if (!Number.isFinite(expectedLondonMaghribH) || Math.abs(actualLondonMaghribMs - expectedLondonMaghribMs) > 1000) {
    errors.push(
      `London 2026-06-21 Jafari 4.5-deg Maghrib parity failed: expected ${expectedLondonMaghribMs}ms, got ${actualLondonMaghribMs}ms (delta ${actualLondonMaghribMs - expectedLondonMaghribMs}ms)`
    );
  }

  // 9. Svalbard monotonic chronological order under MoonsightingCommittee offsets and extreme adjustments
  const svalbardDates = [
    { year: 2026, month: 6, day: 21 },
    { year: 2026, month: 12, day: 21 }
  ];
  for (const civil of svalbardDates) {
    checks++;
    const s = AstroEngine.computeDaySchedule(
      { lat: 78.2232, lng: 15.6267 },
      civil,
      { method: "MoonsightingCommittee", highLatitudeRule: "recommended" },
      { timeZone: "Arctic/Longyearbyen" }
    );
    const { pt } = s;
    const ordered =
      pt.fajr <= pt.sunrise &&
      pt.sunrise <= pt.dhuhr &&
      pt.dhuhr <= pt.asr &&
      pt.asr <= pt.sunset &&
      pt.sunset <= pt.maghrib &&
      pt.maghrib <= pt.isha;
    if (!ordered) {
      errors.push(
        `Svalbard ${civil.year}-${civil.month}-${civil.day} MoonsightingCommittee monotonic order violated: dhuhr=${pt.dhuhr.toISOString()}, asr=${pt.asr.toISOString()}, sunset=${pt.sunset.toISOString()}`
      );
    }
  }

  // 10. Active nafila_maghrib and ghufayla windows on short summer nights (Reykjavik & Tromso) + equal boundary
  const shortNightCities = [
    { name: "Reykjavik", lat: 64.1466, lng: -21.9426, tz: "Atlantic/Reykjavik" },
    { name: "Tromso", lat: 69.6492, lng: 18.9553, tz: "Europe/Oslo" }
  ];
  for (const city of shortNightCities) {
    checks++;
    const s = AstroEngine.computeDaySchedule(
      { lat: city.lat, lng: city.lng },
      summerSolstice,
      { method: "Jafari", highLatitudeRule: "recommended" },
      { timeZone: city.tz }
    );
    const stations = WorshipSchedule.buildCoreWorshipStations({
      dayPt: s.pt,
      eveningPt: s.pt,
      eveningSunnah: s.sunnah,
      nextFajr: s.nextFajr,
      prevSunset: s.prevSunset,
      ongoingSunnah: s.ongoingNight,
      isAfterSunset: true
    });
    const nafilaMaghrib = stations.find(st => st.id === "nafila_maghrib");
    const ghufayla = stations.find(st => st.id === "ghufayla");
    if (!nafilaMaghrib || !ghufayla) {
      errors.push(`${city.name} 2026-06-21: missing nafila_maghrib or ghufayla station`);
      continue;
    }
    if (nafilaMaghrib.time.getTime() > nafilaMaghrib.endTime.getTime() || ghufayla.time.getTime() > ghufayla.endTime.getTime()) {
      errors.push(`${city.name} 2026-06-21: inverted nafila_maghrib or ghufayla window`);
      continue;
    }
    const probeMs = Math.floor((ghufayla.time.getTime() + ghufayla.endTime.getTime()) / 2);
    const { activeNow } = WorshipSchedule.partitionStations(new Date(probeMs), stations);
    const activeIds = new Set(activeNow.map(st => st.id));
    if (!activeIds.has("nafila_maghrib") || !activeIds.has("ghufayla")) {
      errors.push(`${city.name} 2026-06-21: expected nafila_maghrib and ghufayla in activeNow at ${new Date(probeMs).toISOString()}`);
    }
  }

  checks++;
  const equalPt = { ...meccaBase.pt, isha: new Date(meccaBase.pt.maghrib.getTime()) };
  const equalStations = WorshipSchedule.buildCoreWorshipStations({
    dayPt: equalPt,
    eveningPt: equalPt,
    eveningSunnah: meccaBase.sunnah,
    nextFajr: meccaBase.nextFajr,
    prevSunset: meccaBase.prevSunset,
    ongoingSunnah: meccaBase.ongoingNight,
    isAfterSunset: true
  });
  for (const id of ["nafila_maghrib", "ghufayla"]) {
    const st = equalStations.find(item => item.id === id);
    if (!st || st.time.getTime() !== equalPt.isha.getTime() || st.time.getTime() > st.endTime.getTime()) {
      errors.push(`Equal maghrib===isha boundary: ${id} failed non-negative clamp`);
    }
  }

  // 11. Oslo summer solstice under default Jafari + recommended: sunset < maghrib < isha < middleOfTheNight & active nawafil
  checks++;
  const osloSummer = AstroEngine.computeDaySchedule(
    { lat: 59.9139, lng: 10.7522 },
    summerSolstice,
    { method: "Jafari", highLatitudeRule: "recommended" },
    { timeZone: "Europe/Oslo" }
  );
  if (!(osloSummer.pt.sunset < osloSummer.pt.maghrib && osloSummer.pt.maghrib < osloSummer.pt.isha && osloSummer.pt.isha < osloSummer.sunnah.middleOfTheNight)) {
    errors.push(
      `Oslo 2026-06-21 Jafari/recommended strict nocturnal order violated: sunset=${osloSummer.pt.sunset.toISOString()}, maghrib=${osloSummer.pt.maghrib.toISOString()}, isha=${osloSummer.pt.isha.toISOString()}, mid=${osloSummer.sunnah.middleOfTheNight.toISOString()}`
    );
  } else {
    const osloStations = WorshipSchedule.buildCoreWorshipStations({
      dayPt: osloSummer.pt,
      eveningPt: osloSummer.pt,
      eveningSunnah: osloSummer.sunnah,
      nextFajr: osloSummer.nextFajr,
      prevSunset: osloSummer.prevSunset,
      ongoingSunnah: osloSummer.ongoingNight,
      isAfterSunset: true
    });
    const gh = osloStations.find(st => st.id === "ghufayla");
    const osloProbeMs = Math.floor((gh.time.getTime() + gh.endTime.getTime()) / 2);
    const { activeNow: osloActive } = WorshipSchedule.partitionStations(new Date(osloProbeMs), osloStations);
    const osloActiveIds = new Set(osloActive.map(st => st.id));
    if (!osloActiveIds.has("nafila_maghrib") || !osloActiveIds.has("ghufayla")) {
      errors.push("Oslo 2026-06-21 Jafari/recommended: expected nafila_maghrib and ghufayla in activeNow");
    }
  }

  // 12. Every core station satisfies time <= endTime across high-lat cities, solstices, rules, and showIshaOpt states
  for (const city of highLatCities) {
    for (const civil of highLatDates) {
      for (const rule of rules) {
        const s = AstroEngine.computeDaySchedule(
          { lat: city.lat, lng: city.lng },
          civil,
          { method: "Jafari", highLatitudeRule: rule },
          { timeZone: city.tz }
        );
        for (const showIshaOpt of [false, true]) {
          checks++;
          const core = WorshipSchedule.buildCoreWorshipStations({
            dayPt: s.pt,
            eveningPt: s.pt,
            eveningSunnah: s.sunnah,
            nextFajr: s.nextFajr,
            prevSunset: s.prevSunset,
            ongoingSunnah: s.ongoingNight,
            showShuruq: true,
            showIshaOpt
          });
          for (const st of core) {
            if (!isFiniteDate(st.time) || !isFiniteDate(st.endTime) || st.time.getTime() > st.endTime.getTime()) {
              errors.push(`${city.name} ${civil.year}-${civil.month}-${civil.day} ${rule} showIshaOpt=${showIshaOpt}: station ${st.id} inverted (${st.time?.toISOString()} > ${st.endTime?.toISOString()})`);
            }
          }
        }
      }
    }
  }

  // 13. Reykjavik post-midnight sunset: stays in day phase (rollover=-1, isPreFajr=false) until prevPt.sunset passes
  checks++;
  const reykCoords = { lat: 64.1466, lng: -21.9426 };
  const reykJune21 = AstroEngine.computeDaySchedule(reykCoords, { year: 2026, month: 6, day: 21 }, { method: "Jafari" }, { timeZone: "Atlantic/Reykjavik" });
  const reykJune22 = AstroEngine.computeDaySchedule(reykCoords, { year: 2026, month: 6, day: 22 }, { method: "Jafari" }, { timeZone: "Atlantic/Reykjavik" });
  const beforePostMidSunset = new Date("2026-06-22T00:02:00Z");
  const afterPostMidSunset = new Date(reykJune21.pt.sunset.getTime() + 5000);
  const ctxBeforeSunset = WorshipSchedule.resolveIslamicDayContext({
    now: beforePostMidSunset,
    pt: reykJune22.pt,
    prevPt: reykJune21.pt,
    timeZone: "Atlantic/Reykjavik"
  });
  if (ctxBeforeSunset.solarPhase !== "day" || ctxBeforeSunset.isPreFajr !== false || ctxBeforeSunset.rollover !== -1) {
    errors.push(`Reykjavik 2026-06-22T00:02:00Z: expected day/isPreFajr=false/rollover=-1, got ${JSON.stringify({ solarPhase: ctxBeforeSunset.solarPhase, isPreFajr: ctxBeforeSunset.isPreFajr, rollover: ctxBeforeSunset.rollover })}`);
  }
  const ctxAfterSunset = WorshipSchedule.resolveIslamicDayContext({
    now: afterPostMidSunset,
    pt: reykJune22.pt,
    prevPt: reykJune21.pt,
    timeZone: "Atlantic/Reykjavik"
  });
  if (ctxAfterSunset.solarPhase !== "night" || ctxAfterSunset.isPreFajr !== true || ctxAfterSunset.rollover !== 0) {
    errors.push(`Reykjavik after post-midnight sunset: expected night/isPreFajr=true/rollover=0, got ${JSON.stringify({ solarPhase: ctxAfterSunset.solarPhase, isPreFajr: ctxAfterSunset.isPreFajr, rollover: ctxAfterSunset.rollover })}`);
  }

  // 13b. High-latitude summer solstice with uncapped negative manual Fajr offset placing nextPt.fajr before civil midnight
  checks++;
  const londonCoords = { lat: 51.5074, lng: -0.1278 };
  const londonNegFajrSettings = { method: "Jafari", adjustments: { fajr: -180 } };
  const londonJune20 = AstroEngine.computeDaySchedule(londonCoords, { year: 2026, month: 6, day: 20 }, londonNegFajrSettings, { timeZone: "Europe/London" });
  const londonJune21 = AstroEngine.computeDaySchedule(londonCoords, { year: 2026, month: 6, day: 21 }, londonNegFajrSettings, { timeZone: "Europe/London" });
  const londonMidnight = new Date("2026-06-21T00:00:00+01:00");
  if (!(londonJune21.pt.fajr > londonJune20.pt.sunset && londonJune21.pt.fajr < londonMidnight)) {
    errors.push(`London solstice -180m Fajr setup expected nextPt.fajr between sunset and civil midnight, got sunset=${londonJune20.pt.sunset?.toISOString()} nextFajr=${londonJune21.pt.fajr?.toISOString()}`);
  }
  const londonMidNight = new Date(Math.floor((londonJune20.pt.sunset.getTime() + londonJune21.pt.fajr.getTime()) / 2));
  const ctxLondonNight = WorshipSchedule.resolveIslamicDayContext({
    now: londonMidNight,
    pt: londonJune20.pt,
    nextPt: londonJune21.pt,
    timeZone: "Europe/London"
  });
  if (ctxLondonNight.solarPhase !== "night" || ctxLondonNight.sunsetRolled !== true || ctxLondonNight.rollover !== 1) {
    errors.push(`London solstice between sunset and nightEnd: expected solarPhase=night/sunsetRolled=true/rollover=1, got ${JSON.stringify({ solarPhase: ctxLondonNight.solarPhase, sunsetRolled: ctxLondonNight.sunsetRolled, rollover: ctxLondonNight.rollover })}`);
  }
  for (const [label, probe] of [
    ["at nightEnd", londonJune21.pt.fajr],
    ["after nightEnd before midnight", new Date(Math.min(londonJune21.pt.fajr.getTime() + 5 * 60000, londonMidnight.getTime() - 60000))]
  ]) {
    const ctxLondonDay = WorshipSchedule.resolveIslamicDayContext({
      now: probe,
      pt: londonJune20.pt,
      nextPt: londonJune21.pt,
      timeZone: "Europe/London"
    });
    if (ctxLondonDay.solarPhase !== "day" || ctxLondonDay.sunsetRolled !== true || ctxLondonDay.isAfterSunset !== true || ctxLondonDay.rollover !== 1) {
      errors.push(`London solstice ${label}: expected solarPhase=day/sunsetRolled=true/rollover=1, got ${JSON.stringify({ solarPhase: ctxLondonDay.solarPhase, sunsetRolled: ctxLondonDay.sunsetRolled, rollover: ctxLondonDay.rollover })}`);
    }
  }
  const ctxMissingNightEnd = WorshipSchedule.resolveIslamicDayContext({
    now: new Date(londonJune20.pt.sunset.getTime() + 60000),
    pt: { sunset: londonJune20.pt.sunset },
    nextPt: null,
    timeZone: "Europe/London"
  });
  if (ctxMissingNightEnd.solarPhase !== "night" || ctxMissingNightEnd.nightEnd !== null || ctxMissingNightEnd.sunsetRolled !== true) {
    errors.push(`Post-sunset with missing nightEnd fallback: expected solarPhase=night/nightEnd=null/sunsetRolled=true, got ${JSON.stringify({ solarPhase: ctxMissingNightEnd.solarPhase, nightEnd: ctxMissingNightEnd.nightEnd, sunsetRolled: ctxMissingNightEnd.sunsetRolled })}`);
  }

  // 14. Omitted timeZone parity with runtime local timezone in AstroEngine.computeDaySchedule
  checks++;
  const runtimeTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  if (TzDate.isValidTimeZone(runtimeTz)) {
    const omitted = AstroEngine.computeDaySchedule({ lat: -13.8333, lng: -171.7518 }, { year: 2026, month: 6, day: 21 }, { method: "Jafari" });
    const explicit = AstroEngine.computeDaySchedule({ lat: -13.8333, lng: -171.7518 }, { year: 2026, month: 6, day: 21 }, { method: "Jafari" }, { timeZone: runtimeTz });
    if (omitted.pt.dhuhr.getTime() !== explicit.pt.dhuhr.getTime()) {
      errors.push(`Omitted timeZone dhuhr (${omitted.pt.dhuhr.toISOString()}) differed from explicit runtime tz ${runtimeTz} (${explicit.pt.dhuhr.toISOString()})`);
    }
  }

  // 15. Chronological night invariants under extreme unbounded manual offsets
  checks++;
  const najafDec = { year: 2026, month: 12, day: 15 };
  const najafLoc = { lat: 32.0, lng: 44.336 };
  const negNight = AstroEngine.computeDaySchedule(najafLoc, najafDec, { method: "Jafari", adjustments: { nightPrayer: -600 } }, { timeZone: "Asia/Baghdad" });
  if (negNight.pt.nightPrayer.getTime() !== negNight.pt.sunset.getTime()) {
    errors.push(`nightPrayer=-600 must clamp to sunset (${negNight.pt.sunset.toISOString()}), got ${negNight.pt.nightPrayer.toISOString()}`);
  }
  const posNight = AstroEngine.computeDaySchedule(najafLoc, najafDec, { method: "Jafari", adjustments: { nightPrayer: 600 } }, { timeZone: "Asia/Baghdad" });
  if (posNight.pt.nightPrayer.getTime() !== posNight.nextFajr.getTime()) {
    errors.push(`nightPrayer=+600 must clamp to nextFajr (${posNight.nextFajr.toISOString()}), got ${posNight.pt.nightPrayer.toISOString()}`);
  }
  const posNightCore = WorshipSchedule.buildCoreWorshipStations({
    ...WorshipSchedule.resolveScheduleTimeContext({ now: new Date("2026-12-15T18:00:00Z"), baseTimes: posNight })
  });
  const saharPos = posNightCore.find(s => s.id === "sahar");
  if (!saharPos || Math.round((saharPos.endTime.getTime() - saharPos.time.getTime()) / 60000) !== 45) {
    errors.push("nightPrayer=+600 must preserve 45-minute Sahar window");
  }
  const extremeFajr = AstroEngine.computeDaySchedule(najafLoc, najafDec, { method: "Jafari", adjustments: { fajr: -800, maghrib: 600, isha: 600 } }, { timeZone: "Asia/Baghdad" });
  if (
    !(extremeFajr.pt.sunset < extremeFajr.sunnah.middleOfTheNight &&
      extremeFajr.sunnah.middleOfTheNight < extremeFajr.sunnah.lastThirdOfTheNight &&
      extremeFajr.sunnah.lastThirdOfTheNight < extremeFajr.nextFajr) ||
    !(extremeFajr.pt.sunset <= extremeFajr.pt.maghrib && extremeFajr.pt.maghrib <= extremeFajr.pt.isha && extremeFajr.pt.isha < extremeFajr.sunnah.middleOfTheNight)
  ) {
    errors.push("Extreme fajr=-800 + maghrib/isha=+600 violated chronological night invariants");
  }
  const collapsedBounds = PrayerTiming.computeNightBoundaries(new Date("2026-12-15T14:00:00Z"), new Date("2026-12-15T12:00:00Z"));
  if (Number.isNaN(collapsedBounds.middleOfTheNight.getTime()) || collapsedBounds.middleOfTheNight.getTime() !== Date.parse("2026-12-15T14:00:00Z")) {
    errors.push("PrayerTiming.computeNightBoundaries must return valid collapsed Date at sunset for inverted valid Dates");
  }

  // 16. Nordic summer Maghrib 4.5-deg preservation & finite astronomical Fajr preservation above 48 deg
  const nordicMaghribCities = [
    { name: "Stockholm", lat: 59.3293, lng: 18.0686, tz: "Europe/Stockholm" },
    { name: "Oslo", lat: 59.9139, lng: 10.7522, tz: "Europe/Oslo" },
    { name: "Helsinki", lat: 60.1699, lng: 24.9384, tz: "Europe/Helsinki" }
  ];
  for (const city of nordicMaghribCities) {
    checks++;
    const s = AstroEngine.computeDaySchedule(
      { lat: city.lat, lng: city.lng },
      summerSolstice,
      { method: "Jafari", highLatitudeRule: "recommended" },
      { timeZone: city.tz }
    );
    const expectedMagH = AstroEngine.solveAltitudeUtcHours(2026, 6, 21, city.lat, city.lng, -4.5, false);
    const expectedMagMs = Math.trunc(solsticeDayStartMs + expectedMagH * 3600000);
    if (!Number.isFinite(expectedMagH) || Math.abs(s.pt.maghrib.getTime() - expectedMagMs) > 1000) {
      errors.push(`${city.name} 2026-06-21 Jafari 4.5-deg Maghrib not preserved: expected ${expectedMagMs}ms, got ${s.pt.maghrib.getTime()}ms`);
    }
  }
  const springFiniteCities = [
    { name: "Paris", lat: 48.8566, lng: 2.3522, tz: "Europe/Paris" },
    { name: "London", lat: 51.5074, lng: -0.1278, tz: "Europe/London" },
    { name: "Berlin", lat: 52.52, lng: 13.405, tz: "Europe/Berlin" }
  ];
  const may15StartMs = Date.UTC(2026, 4, 15);
  for (const city of springFiniteCities) {
    checks++;
    const s = AstroEngine.computeDaySchedule(
      { lat: city.lat, lng: city.lng },
      { year: 2026, month: 5, day: 15 },
      { method: "Jafari", highLatitudeRule: "recommended" },
      { timeZone: city.tz }
    );
    const expectedFajrH = AstroEngine.solveAltitudeUtcHours(2026, 5, 15, city.lat, city.lng, -16, true);
    const expectedFajrMs = Math.trunc(may15StartMs + expectedFajrH * 3600000);
    if (!Number.isFinite(expectedFajrH) || Math.abs(s.pt.fajr.getTime() - expectedFajrMs) > 1000) {
      errors.push(`${city.name} 2026-05-15 finite 16-deg Fajr overridden: expected ${expectedFajrMs}ms, got ${s.pt.fajr.getTime()}ms`);
    }
  }

  // 17. Polar-circle (Tromso) and 55-deg MoonsightingCommittee continuity (no >60m jump)
  checks++;
  let prevTromso = null;
  for (let d = 0; d < 365; d++) {
    const dt = new Date(Date.UTC(2026, 0, 1 + d));
    const civil = { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
    const s = AstroEngine.computeDaySchedule({ lat: 69.6492, lng: 18.9553 }, civil, { method: "Jafari" }, { timeZone: "Europe/Oslo" });
    const base = Date.UTC(civil.year, civil.month - 1, civil.day);
    const cur = ["fajr", "sunrise", "dhuhr", "asr", "sunset", "maghrib", "isha"].map(k => (s.pt[k].getTime() - base) / MS_MIN);
    if (prevTromso) {
      for (let idx = 0; idx < cur.length; idx++) {
        if (Math.abs(cur[idx] - prevTromso[idx]) > 60) {
          errors.push(`Tromso ${civil.year}-${civil.month}-${civil.day}: prayer[${idx}] jumped ${(cur[idx] - prevTromso[idx]).toFixed(1)} min`);
        }
      }
    }
    prevTromso = cur;
  }
  checks++;
  const ms54 = AstroEngine.computeDaySchedule({ lat: 54.99, lng: 0 }, summerSolstice, { method: "MoonsightingCommittee" }, { timeZone: "Europe/London" });
  const ms55 = AstroEngine.computeDaySchedule({ lat: 55.01, lng: 0 }, summerSolstice, { method: "MoonsightingCommittee" }, { timeZone: "Europe/London" });
  if (Math.abs(ms55.pt.fajr.getTime() - ms54.pt.fajr.getTime()) > MS_MIN || Math.abs(ms55.pt.isha.getTime() - ms54.pt.isha.getTime()) > MS_MIN) {
    errors.push(`MoonsightingCommittee 55-deg boundary jump: fajrDiff=${((ms55.pt.fajr - ms54.pt.fajr) / MS_MIN).toFixed(2)}m ishaDiff=${((ms55.pt.isha - ms54.pt.isha) / MS_MIN).toFixed(2)}m`);
  }

  // 18. Post-midnight sunset getNextSunsetBoundary returns imminent prevSunset instead of skipping 24h
  checks++;
  const nextReykSunset = SunsetBoundary.getNextSunsetBoundary(beforePostMidSunset, reykCoords, null, "Atlantic/Reykjavik");
  if (!nextReykSunset || Math.abs(nextReykSunset.getTime() - reykJune21.pt.sunset.getTime()) > 1000) {
    errors.push(`Reykjavik getNextSunsetBoundary at 00:02Z must return imminent prevSunset (${reykJune21.pt.sunset.toISOString()}), got ${nextReykSunset?.toISOString()}`);
  }

  // 19. Post-midnight sunset resolveScheduleTimeContext nextFajr, getPrayerPeriodBucket, and polar winter sunrise clamp (v179)
  checks++;
  const reykCtx = WorshipSchedule.resolveScheduleTimeContext({
    now: beforePostMidSunset,
    baseTimes: reykJune22,
    prevBaseTimes: reykJune21
  });
  if (!reykCtx.nextFajr || reykCtx.nextFajr.getTime() !== reykJune22.pt.fajr.getTime()) {
    errors.push(`Reykjavik pre-prevSunset nextFajr must equal June 22 Fajr (${reykJune22.pt.fajr.toISOString()}), got ${reykCtx.nextFajr?.toISOString()}`);
  }
  const reykBucket = PrayerTiming.getPrayerPeriodBucket(beforePostMidSunset, reykJune22);
  if (reykBucket !== 4.5 && reykBucket !== 4) {
    errors.push(`Reykjavik pre-prevSunset getPrayerPeriodBucket must classify as daytime (4/4.5), got ${reykBucket}`);
  }
  const tromsoWinter = AstroEngine.computeDaySchedule({ lat: 69.6492, lng: 18.9553 }, { year: 2026, month: 12, day: 21 }, { method: "Jafari" }, { timeZone: "Europe/Oslo" });
  const polarSunriseWin = WorshipSchedule.resolveClassifiedWindow("sunrise", {
    pt: tromsoWinter.pt,
    sunnah: tromsoWinter.sunnah,
    nextFajr: tromsoWinter.nextFajr,
    now: tromsoWinter.pt.sunrise,
    isAfterSunset: false,
    isPreFajr: false
  });
  if (!polarSunriseWin || polarSunriseWin.end.getTime() > tromsoWinter.pt.dhuhr.getTime()) {
    errors.push(`Polar winter sunrise window must clamp to Dhuhr (${tromsoWinter.pt.dhuhr.toISOString()}), got ${polarSunriseWin?.end?.toISOString()}`);
  }

  // 20. SeventhOfTheNight mid-latitude parity & smooth polar Asr / TwilightAngle Maghrib transitions (v179)
  for (const midCity of [
    { name: "Baghdad", ...BAGHDAD_COORDS, tz: BAGHDAD_TZ },
    { name: "NewYork", lat: 40.7128, lng: -74.006, tz: "America/New_York" }
  ]) {
    checks++;
    const mSched = AstroEngine.computeDaySchedule({ lat: midCity.lat, lng: midCity.lng }, summerSolstice, { method: "Jafari", highLatitudeRule: "MiddleOfTheNight" }, { timeZone: midCity.tz });
    const sSched = AstroEngine.computeDaySchedule({ lat: midCity.lat, lng: midCity.lng }, summerSolstice, { method: "Jafari", highLatitudeRule: "SeventhOfTheNight" }, { timeZone: midCity.tz });
    if (mSched.pt.fajr.getTime() !== sSched.pt.fajr.getTime() || mSched.pt.isha.getTime() !== sSched.pt.isha.getTime()) {
      errors.push(`${midCity.name} June 21 SeventhOfTheNight altered finite mid-latitude Fajr/Isha`);
    }
  }
  checks++;
  let prevAsrHanafi = null;
  let prevMagTwilightSpan = null;
  for (let d = 0; d < 365; d++) {
    const dt = new Date(Date.UTC(2026, 0, 1 + d));
    const civil = { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
    const base = Date.UTC(civil.year, civil.month - 1, civil.day);
    const sHanafi = AstroEngine.computeDaySchedule({ lat: 69.6492, lng: 18.9553 }, civil, { method: "Jafari", madhab: "Hanafi" }, { timeZone: "Europe/Oslo" });
    const sTw = AstroEngine.computeDaySchedule({ lat: 69.6492, lng: 18.9553 }, civil, { method: "Jafari", highLatitudeRule: "TwilightAngle" }, { timeZone: "Europe/Oslo" });
    const asrTod = (sHanafi.pt.asr.getTime() - base) / MS_MIN;
    const magSpan = (sTw.pt.maghrib.getTime() - sTw.pt.sunset.getTime()) / MS_MIN;
    if (prevAsrHanafi !== null && Math.abs(asrTod - prevAsrHanafi) > 20) {
      errors.push(`Tromso Hanafi Asr jumped ${(asrTod - prevAsrHanafi).toFixed(1)}m on ${civil.year}-${civil.month}-${civil.day}`);
    }
    if (prevMagTwilightSpan !== null && Math.abs(magSpan - prevMagTwilightSpan) > 15) {
      errors.push(`Tromso TwilightAngle Maghrib span jumped ${(magSpan - prevMagTwilightSpan).toFixed(1)}m on ${civil.year}-${civil.month}-${civil.day}`);
    }
    prevAsrHanafi = asrTod;
    prevMagTwilightSpan = magSpan;
  }

  // 21. Wave 9 Batch 24 (v186): Maghrib invariant under negative Isha offset / 0-deg Isha angle, high-lat Sahar >= midnight, MoonsightingCommittee 18-deg & seasonal Isha
  checks++;
  const najafBaseMag = AstroEngine.computeDaySchedule(najafLoc, najafDec, { method: "Jafari" }, { timeZone: "Asia/Baghdad" });
  const najafNegIsha = AstroEngine.computeDaySchedule(najafLoc, najafDec, { method: "Jafari", adjustments: { isha: -120 } }, { timeZone: "Asia/Baghdad" });
  if (najafNegIsha.pt.maghrib.getTime() !== najafBaseMag.pt.maghrib.getTime()) {
    errors.push(`Negative Isha offset (-120m) shifted Maghrib earlier: expected ${najafBaseMag.pt.maghrib.toISOString()}, got ${najafNegIsha.pt.maghrib.toISOString()}`);
  }
  const najafZeroIshaAngle = AstroEngine.computeDaySchedule(najafLoc, najafDec, { method: "Other", customAngles: { fajr: 16, maghrib: 4.5, isha: 0 } }, { timeZone: "Asia/Baghdad" });
  if (najafZeroIshaAngle.pt.maghrib.getTime() !== najafBaseMag.pt.maghrib.getTime()) {
    errors.push(`Custom 0-deg Isha angle shifted Maghrib earlier: expected ${najafBaseMag.pt.maghrib.toISOString()}, got ${najafZeroIshaAngle.pt.maghrib.toISOString()}`);
  }
  checks++;
  for (const city of shortNightCities) {
    const s = AstroEngine.computeDaySchedule({ lat: city.lat, lng: city.lng }, summerSolstice, { method: "Jafari" }, { timeZone: city.tz });
    const core = WorshipSchedule.buildCoreWorshipStations({
      dayPt: s.pt,
      eveningPt: s.pt,
      eveningSunnah: s.sunnah,
      nextFajr: s.nextFajr,
      prevSunset: s.prevSunset,
      ongoingSunnah: s.ongoingNight,
      isAfterSunset: true
    });
    const sahar = core.find(st => st.id === "sahar");
    if (!sahar || sahar.time.getTime() < s.sunnah.middleOfTheNight.getTime()) {
      errors.push(`${city.name} summer Sahar started before legal midnight: sahar=${sahar?.time?.toISOString()} mid=${s.sunnah.middleOfTheNight.toISOString()}`);
    }
  }
  checks++;
  const meccaMsWinter = AstroEngine.computeDaySchedule(
    { lat: 21.4225241, lng: 39.8261818 },
    { year: 2026, month: 12, day: 21 },
    { method: "MoonsightingCommittee" },
    { timeZone: "Asia/Riyadh" }
  );
  const mecca18IshaH = AstroEngine.solveAltitudeUtcHours(2026, 12, 21, 21.4225241, 39.8261818, -18, false);
  const mecca18IshaMs = Math.trunc(Date.UTC(2026, 11, 21) + mecca18IshaH * 3600000);
  if (Math.abs(meccaMsWinter.pt.isha.getTime() - mecca18IshaMs) > 1000) {
    errors.push(`Mecca winter MoonsightingCommittee Isha must use 18-deg twilight (${new Date(mecca18IshaMs).toISOString()}), got ${meccaMsWinter.pt.isha.toISOString()}`);
  }
  const londonMsSummer = AstroEngine.computeDaySchedule(
    { lat: 51.5074, lng: -0.1278 },
    summerSolstice,
    { method: "MoonsightingCommittee" },
    { timeZone: "Europe/London" }
  );
  const londonMsIshaSpanMin = (londonMsSummer.pt.isha.getTime() - londonMsSummer.pt.sunset.getTime()) / MS_MIN;
  if (!(londonMsIshaSpanMin > 78 && londonMsIshaSpanMin < 84)) {
    errors.push(`London summer MoonsightingCommittee seasonal Isha span expected ~80.8m (d=75+6.14*lat/55), got ${londonMsIshaSpanMin.toFixed(2)}m`);
  }

  // 22. TwilightAngle Isha solar-depression margin blend & uniform 2.5-deg polar blend band continuity
  const ishaExactCases = [
    { name: "London 2026-05-25", lat: 51.5074, lng: -0.1278, tz: "Europe/London", civil: { year: 2026, month: 5, day: 25 } },
    { name: "Frankfurt 2026-06-10", lat: 50.1109, lng: 8.6821, tz: "Europe/Berlin", civil: { year: 2026, month: 6, day: 10 } },
    { name: "Falklands 2026-11-25", lat: -51.6977, lng: -57.8517, tz: "Atlantic/Stanley", civil: { year: 2026, month: 11, day: 25 } }
  ];
  for (const tc of ishaExactCases) {
    checks++;
    const s = AstroEngine.computeDaySchedule(
      { lat: tc.lat, lng: tc.lng },
      tc.civil,
      { method: "Jafari", highLatitudeRule: "recommended" },
      { timeZone: tc.tz }
    );
    const dayStart = Date.UTC(tc.civil.year, tc.civil.month - 1, tc.civil.day);
    const astroIshaH = AstroEngine.solveAltitudeUtcHours(tc.civil.year, tc.civil.month, tc.civil.day, tc.lat, tc.lng, -14, false);
    const astroIshaMs = Math.trunc(dayStart + astroIshaH * 3600000);
    if (!Number.isFinite(astroIshaH) || Math.abs(s.pt.isha.getTime() - astroIshaMs) > 1000) {
      errors.push(`${tc.name} Jafari 14-deg Isha prematurely clamped: expected ${new Date(astroIshaMs).toISOString()}, got ${s.pt.isha.toISOString()}`);
    }
  }
  checks++;
  {
    const londonJun20 = AstroEngine.computeDaySchedule(
      { lat: 51.5074, lng: -0.1278 },
      { year: 2026, month: 6, day: 20 },
      { method: "Jafari", highLatitudeRule: "recommended" },
      { timeZone: "Europe/London" }
    );
    const astroH = AstroEngine.solveAltitudeUtcHours(2026, 6, 20, 51.5074, -0.1278, -14, false);
    const astroMs = Math.trunc(Date.UTC(2026, 5, 20) + astroH * 3600000);
    const diffMin = (astroMs - londonJun20.pt.isha.getTime()) / MS_MIN;
    if (!(diffMin >= 0 && diffMin < 40)) {
      errors.push(`London 2026-06-20 Jafari Isha must blend smoothly and eliminate 60.37m early clamp (diff=${diffMin.toFixed(2)}m)`);
    }
  }

  const polarContinuityCities = [
    { name: "Reykjavik", lat: 64.1466, lng: -21.9426, tz: "Atlantic/Reykjavik", maxFajrJump: 15, maxIshaJump: 20, maxMidJump: 15 },
    { name: "Oulu", lat: 65.0121, lng: 25.4651, tz: "Europe/Helsinki", maxFajrJump: 15, maxIshaJump: 20, maxMidJump: 15 },
    { name: "Tromso", lat: 69.6492, lng: 18.9553, tz: "Europe/Oslo", maxFajrJump: 25, maxIshaJump: 25, maxMidJump: 20 },
    { name: "Copenhagen", lat: 55.6761, lng: 12.5683, tz: "Europe/Copenhagen", maxFajrJump: 10, maxIshaJump: 12, maxMidJump: 10 },
    { name: "Stockholm", lat: 59.3293, lng: 18.0686, tz: "Europe/Stockholm", maxFajrJump: 12, maxIshaJump: 15, maxMidJump: 12 }
  ];
  for (const city of polarContinuityCities) {
    checks++;
    let prevFajr = null;
    let prevIsha = null;
    let prevMid = null;
    let maxFajrDelta = 0;
    let maxIshaDelta = 0;
    let maxMidDelta = 0;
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
      if (!(s.pt.sunset <= s.pt.maghrib && s.pt.maghrib <= s.pt.isha && s.pt.isha < s.sunnah.middleOfTheNight)) {
        errors.push(`${city.name} ${civil.year}-${civil.month}-${civil.day}: invalid sunset<=maghrib<=isha<midnight order`);
      }
      const fajrTod = (s.pt.fajr.getTime() - base) / MS_MIN;
      const ishaTod = (s.pt.isha.getTime() - base) / MS_MIN;
      const midTod = (s.sunnah.middleOfTheNight.getTime() - base) / MS_MIN;
      if (prevFajr !== null) {
        maxFajrDelta = Math.max(maxFajrDelta, Math.abs(fajrTod - prevFajr));
        maxIshaDelta = Math.max(maxIshaDelta, Math.abs(ishaTod - prevIsha));
        maxMidDelta = Math.max(maxMidDelta, Math.abs(midTod - prevMid));
      }
      prevFajr = fajrTod;
      prevIsha = ishaTod;
      prevMid = midTod;
    }
    if (maxFajrDelta >= city.maxFajrJump) {
      errors.push(`${city.name} 2026 max 1-day Fajr jump ${maxFajrDelta.toFixed(2)}m >= ${city.maxFajrJump}m`);
    }
    if (maxIshaDelta >= city.maxIshaJump) {
      errors.push(`${city.name} 2026 max 1-day Isha jump ${maxIshaDelta.toFixed(2)}m >= ${city.maxIshaJump}m`);
    }
    if (maxMidDelta >= city.maxMidJump) {
      errors.push(`${city.name} 2026 max 1-day midnight jump ${maxMidDelta.toFixed(2)}m >= ${city.maxMidJump}m`);
    }
  }

  for (const method of Object.keys(AstroEngine.METHOD_PRESETS)) {
    checks++;
    for (const tc of [
      { lat: 51.5074, lng: -0.1278, tz: "Europe/London" },
      { lat: 65.0121, lng: 25.4651, tz: "Europe/Helsinki" }
    ]) {
      const s = AstroEngine.computeDaySchedule(
        { lat: tc.lat, lng: tc.lng },
        summerSolstice,
        { method, highLatitudeRule: "recommended" },
        { timeZone: tc.tz }
      );
      if (!(s.pt.sunset <= s.pt.maghrib && s.pt.maghrib <= s.pt.isha && s.pt.isha < s.sunnah.middleOfTheNight)) {
        errors.push(`Preset ${method} at lat ${tc.lat} solstice violated sunset<=maghrib<=isha<midnight`);
      }
    }
  }

  // 18. Negative manual Maghrib offsets honored with Asr floor while preserving sea-level sunset & interval Isha shifts
  {
    const testDate = { year: 2026, month: 3, day: 15 };
    const baghdad = { ...BAGHDAD_COORDS };
    const tzOpt = { timeZone: "Asia/Baghdad" };
    const zeroAnglePresets = ["MuslimWorldLeague", "Egyptian", "Karachi", "UmmAlQura", "Qatar", "Singapore", "NorthAmerica", "Kuwait"];
    const posOffsetPresets = ["Dubai", "MoonsightingCommittee", "Turkey"];

    for (const method of [...zeroAnglePresets, ...posOffsetPresets]) {
      checks++;
      const base = AstroEngine.computeDaySchedule(baghdad, testDate, { method }, tzOpt);
      const neg10 = AstroEngine.computeDaySchedule(baghdad, testDate, { method, adjustments: { maghrib: -10 } }, tzOpt);
      const magDeltaMin = Math.round((neg10.pt.maghrib.getTime() - base.pt.maghrib.getTime()) / MS_MIN);
      if (magDeltaMin !== -10) {
        errors.push(`Preset ${method} maghrib=-10m expected -10m shift, got ${magDeltaMin}m`);
      }
      if (neg10.pt.sunset.getTime() !== base.pt.sunset.getTime()) {
        errors.push(`Preset ${method} maghrib=-10m must keep sea-level pt.sunset unchanged`);
      }
      if (neg10.sunnah.middleOfTheNight.getTime() !== base.sunnah.middleOfTheNight.getTime()) {
        errors.push(`Preset ${method} maghrib=-10m must keep sunnah.middleOfTheNight unchanged`);
      }
      if (!(neg10.pt.asr <= neg10.pt.maghrib && neg10.pt.maghrib <= neg10.pt.isha && neg10.pt.isha < neg10.sunnah.middleOfTheNight)) {
        errors.push(`Preset ${method} maghrib=-10m violated asr<=maghrib<=isha<middleOfTheNight`);
      }
      if (method === "UmmAlQura" || method === "Qatar") {
        const ishaDeltaMin = Math.round((neg10.pt.isha.getTime() - base.pt.isha.getTime()) / MS_MIN);
        const intervalMin = Math.round((neg10.pt.isha.getTime() - neg10.pt.maghrib.getTime()) / MS_MIN);
        if (ishaDeltaMin !== -10 || intervalMin !== 90) {
          errors.push(`Interval preset ${method} maghrib=-10m expected isha shift -10m & 90m interval, got shift=${ishaDeltaMin}m interval=${intervalMin}m`);
        }
      }
    }

    // Other preset at 0-degree maghribAngle
    checks++;
    const otherBase = AstroEngine.computeDaySchedule(baghdad, testDate, { method: "Other", customAngles: { fajr: 18, maghrib: 0, isha: 17 } }, tzOpt);
    const otherNeg10 = AstroEngine.computeDaySchedule(baghdad, testDate, { method: "Other", customAngles: { fajr: 18, maghrib: 0, isha: 17 }, adjustments: { maghrib: -10 } }, tzOpt);
    if (Math.round((otherNeg10.pt.maghrib.getTime() - otherBase.pt.maghrib.getTime()) / MS_MIN) !== -10) {
      errors.push("Other (maghribAngle=0) maghrib=-10m must shift Maghrib earlier by 10 minutes");
    }
    if (otherNeg10.pt.sunset.getTime() !== otherBase.pt.sunset.getTime()) {
      errors.push("Other (maghribAngle=0) maghrib=-10m must preserve sea-level sunset");
    }

    // Extreme -600m offset clamps safely to Asr without inverting chronological order
    checks++;
    const extremeNeg = AstroEngine.computeDaySchedule(baghdad, testDate, { method: "UmmAlQura", adjustments: { maghrib: -600 } }, tzOpt);
    if (extremeNeg.pt.maghrib.getTime() !== extremeNeg.pt.asr.getTime()) {
      errors.push(`Extreme maghrib=-600m must clamp to Asr (${extremeNeg.pt.asr.toISOString()}), got ${extremeNeg.pt.maghrib.toISOString()}`);
    }
    if (!(extremeNeg.pt.asr <= extremeNeg.pt.maghrib && extremeNeg.pt.maghrib <= extremeNeg.pt.isha && extremeNeg.pt.isha < extremeNeg.sunnah.middleOfTheNight)) {
      errors.push("Extreme maghrib=-600m violated asr<=maghrib<=isha<middleOfTheNight");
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
