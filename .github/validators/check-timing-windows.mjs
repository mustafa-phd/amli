import { isDirectExecution, loadCoreDatasets } from "./lib/load-data.mjs";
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
const VALID_TRIGGER_POSITIONS = new Set(["before", "after"]);
const ARABIC_LETTER_RE = /[\u0600-\u06FF]/;
const NIGHT_WORDING_RE = /(?:وليالي|وليلة|ليالي|ليلة|أسحار|سحر)/;
const DAY_WORDING_RE = /(?:أيام|يوم|نهار)/;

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

    if (w.windows !== undefined) {
      if (!Array.isArray(w.windows) || w.windows.length === 0) {
        errors.push(`ID ${idStr}: windows must be a non-empty array when present`);
      } else {
        for (let i = 0; i < w.windows.length; i++) {
          validateSubWindow(idStr, i, w.windows[i], errors);
        }
      }
    }

    // Cross-check is_eve / include_eve flags against calendar_schedule.json
    const schedRules = schedule?.[idStr];
    if (Array.isArray(schedRules) && schedRules.length > 0) {
      const schedIsEve = schedRules.some(r => r.is_eve === true);
      const schedIncEve = schedRules.some(r => r.include_eve === true);
      if (Boolean(w.is_eve) !== schedIsEve) {
        errors.push(`ID ${idStr}: timing_windows.is_eve (${Boolean(w.is_eve)}) diverges from calendar_schedule.json (${schedIsEve})`);
      }
      if (Boolean(w.include_eve) !== schedIncEve) {
        errors.push(`ID ${idStr}: timing_windows.include_eve (${Boolean(w.include_eve)}) diverges from calendar_schedule.json (${schedIncEve})`);
      }
    }

    // Anchor-phase consistency
    if (w.is_eve === true && w.start_anchor === "sunrise" && w.end_anchor === "sunset") {
      errors.push(`ID ${idStr}: is_eve=true contradicts daytime sunrise->sunset anchors`);
    }
    if (w.is_eve === true && w.start_anchor === "sunset" && w.end_anchor === "next_fajr" && item.schedule_anchor === "isha") {
      errors.push(`ID ${idStr}: nocturnal sunset->next_fajr item has stale schedule_anchor='isha' (expected 'layl')`);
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
      if (!isEve && !incEve && NIGHT_WORDING_RE.test(w.label_ar)) {
        errors.push(`ID ${idStr}: daytime-only annual label_ar contains nocturnal wording: ${JSON.stringify(w.label_ar)}`);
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

    // Embedded annual timing labels in guide.performance must match execution_window.label_ar
    if (item.guide && typeof item.guide.performance === "string") {
      const embeddedSpans = extractEmbeddedAnnualTimingSpans(item.guide.performance);
      for (const span of embeddedSpans) {
        if (span.unclosed) {
          errors.push(`ID ${idStr}: unclosed embedded annual timing label in guide.performance: ${JSON.stringify(span.label)}`);
        } else if (span.label !== w.label_ar) {
          errors.push(`ID ${idStr}: guide.performance embedded timing label ${JSON.stringify(span.label)} diverges from execution_window.label_ar ${JSON.stringify(w.label_ar)}`);
        }
      }
    }
  }

  for (const idStr of Object.keys(timing)) {
    if (!fullById.has(idStr)) {
      errors.push(`ID ${idStr}: present in data/timing_windows.json but missing from data/mafatih_full.json`);
    }
  }

  return {
    name: "timing-windows",
    ok: errors.length === 0,
    errors,
    summary: `${Object.keys(timing).length} execution windows validated across schema and schedule eve flags`
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = validateTimingWindows();
  if (!res.ok) {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
  console.log(`[PASS] ${res.name}: ${res.summary}`);
}
