import { runCli, loadCoreDatasets } from "./lib/load-data.mjs";
import { stripArabicDiacritics } from "./lib/arabic-text.mjs";
import { deriveAnnualLabelAr, extractEmbeddedAnnualTimingSpans } from "./build-timing-catalog.mjs";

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
  const { full, timing, schedule } = datasets ?? loadCoreDatasets();

  if (!timing || typeof timing !== "object" || Array.isArray(timing)) {
    errors.push("data/timing_windows.json must be a JSON object");
    return { name: "timing-windows", ok: false, errors, summary: "invalid timing_windows.json" };
  }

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

  for (const idStr of Object.keys(timing)) {
    if (!fullById.has(idStr)) {
      errors.push(`ID ${idStr}: present in data/timing_windows.json but missing from data/mafatih_full.json`);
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

  // Wave 10/14/18 regression guards: ID 95 (Rajab tasbih practice, anytime), IDs 419 & 420 post-prayer, ID 577 in-prayer ('during')
  const item95 = fullById.get("95");
  const ew95 = timing["95"];
  if (
    !item95 ||
    item95.entry_kind !== "practice" ||
    item95.temporal !== "بدون تاريخ أو وقت محدد" ||
    item95.calendar_rules !== undefined ||
    !ew95 ||
    ew95.recurrence !== "anytime"
  ) {
    errors.push(`ID 95 (Rajab tasbih practice): expected practice with recurrence='anytime' and no calendar_rules (got kind=${JSON.stringify(item95?.entry_kind)}, ew=${JSON.stringify(ew95)})`);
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
  for (const fmId of ["429", "542"]) {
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

  // Wave 13/14: Regression guards for bedtime supplications IDs 561, 672, 674 (Isha +15m -> midnight)
  // and excluded canonical duplicates ID 20 (-> 35) & ID 555 (-> 447)
  for (const bedId of ["561", "672", "674"]) {
    const bedItem = fullById.get(bedId);
    const bedEw = timing[bedId];
    if (
      !bedItem ||
      bedItem.schedule_mode !== "timed" ||
      bedItem.schedule_anchor !== "isha" ||
      !bedEw ||
      bedEw.recurrence !== "daily" ||
      bedEw.start_anchor !== "isha" ||
      bedEw.end_anchor !== "midnight" ||
      bedEw.start_offset_mins !== 15
    ) {
      errors.push(
        `ID ${bedId}: expected daily timed isha (+15m) -> midnight bedtime schedule (got mode=${JSON.stringify(bedItem?.schedule_mode)}, anchor=${JSON.stringify(bedItem?.schedule_anchor)}, ew=${JSON.stringify(bedEw)})`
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

await runCli(import.meta.url, validateTimingWindows);
