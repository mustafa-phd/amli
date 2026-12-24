import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { DETAIL_CHUNK_FIELDS, DETAIL_CHUNK_STEP, INDEX_FIELDS, isDirectExecution, listDataShardChunks, readJson, rebuildCatalogManifest, repoPath, REQUIRED_DETAIL_CHUNK_FILES, REQUIRED_MANIFEST_FILES, walkFiles } from "./lib/load-data.mjs";
import { collectBucketIds, createEmptyBuckets, indexRulesIntoBuckets } from "./lib/schedule-buckets.mjs";

const SECONDARY_SOURCE_IDS = new Set([
  "bihar_al_anwar",
  "zad_al_maad",
  "tuhfat_al_zair",
  "wasail_al_shia",
  "al_sahifa_al_alawiyya",
  "awalim_al_ulum"
]);
const COMPILER_SOURCE_IDS = new Set(["mafatih_al_jinan", "baqiyat_al_salihat", "mafatih"]);

function getCitationSourceTier(citation, sourceById = null) {
  if (!citation || typeof citation !== "object") return "primary";
  if (citation.source_tier === "primary" || citation.source_tier === "secondary" || citation.source_tier === "compiler") {
    return citation.source_tier;
  }
  const sid = typeof citation.source_id === "string" ? citation.source_id.trim() : "";
  if (sid && sourceById && typeof sourceById.get === "function") {
    const src = sourceById.get(sid);
    if (src && (src.source_tier === "primary" || src.source_tier === "secondary" || src.source_tier === "compiler")) {
      return src.source_tier;
    }
  }
  if (SECONDARY_SOURCE_IDS.has(sid)) return "secondary";
  if (COMPILER_SOURCE_IDS.has(sid) || (!sid && citation.narrator_specificity === "compiler")) return "compiler";
  return "primary";
}

function isSpecificPaginatedCitation(c) {
  return Boolean(c && typeof c === "object" && c.narrator_specificity === "specific" && Number.isInteger(c.page) && c.page >= 1);
}

export function computeVerificationTier(status, citations, isStructuralIntro = false, sourceById = null) {
  if (isStructuralIntro) return "structural_note";
  if (status === "mafatih_only") return "mafatih_only";
  if (status !== "verified") return "pending_review";
  const list = Array.isArray(citations) ? citations.filter(c => c && typeof c === "object") : [];
  if (list.length === 0) return "source_linked";
  const primary = [];
  const secondary = [];
  for (let i = 0; i < list.length; i++) {
    const t = getCitationSourceTier(list[i], sourceById);
    if (t === "primary") primary.push(list[i]);
    else if (t === "secondary") secondary.push(list[i]);
  }
  if (primary.length > 0) {
    if (primary.some(isSpecificPaginatedCitation)) return "page_verified";
    if (primary.some(c => c.narrator_specificity !== "generic_umbrella")) return "source_linked";
    return "umbrella_linked";
  }
  if (secondary.length > 0) {
    return secondary.some(isSpecificPaginatedCitation) ? "secondary_verified" : "secondary_linked";
  }
  return "mafatih_only";
}

function expandCitation(citation, sourceById, idStr, index) {
  const src = sourceById.get(citation?.source_id);
  if (!src) {
    throw new Error(`ID ${idStr} citation[${index}]: unknown source_id ${JSON.stringify(citation?.source_id)}`);
  }
  const expanded = {
    source_id: citation.source_id,
    source_tier: src.source_tier,
    primary_book: src.book_title,
    author: src.author,
    edition: src.edition,
    narrator: citation.narrator,
    narrator_specificity: citation.narrator_specificity,
    section: citation.section
  };
  if (citation.volume !== undefined) expanded.volume = citation.volume;
  if (citation.page !== undefined) expanded.page = citation.page;
  expanded.volume_page = citation.volume_page;
  expanded.note = citation.note;
  return expanded;
}

export function projectCompactCitation(citation) {
  const compact = {
    source_id: citation.source_id,
    narrator: citation.narrator,
    narrator_specificity: citation.narrator_specificity,
    section: citation.section
  };
  if (citation.volume !== undefined) compact.volume = citation.volume;
  if (citation.page !== undefined) compact.page = citation.page;
  compact.note = citation.note;
  return compact;
}

const HIJRI_MONTHS_GENITIVE = {
  1: "محرم",
  2: "صفر",
  3: "ربيع الأول",
  4: "ربيع الآخر",
  5: "جمادى الأولى",
  6: "جمادى الآخرة",
  7: "رجب",
  8: "شعبان",
  9: "رمضان",
  10: "شوال",
  11: "ذي القعدة",
  12: "ذي الحجة"
};

const SOLAR_MONTHS_AR = {
  1: "كانون الثاني",
  2: "شباط",
  3: "آذار",
  4: "نيسان",
  5: "أيار",
  6: "حزيران",
  7: "تموز",
  8: "آب",
  9: "أيلول",
  10: "تشرين الأول",
  11: "تشرين الثاني",
  12: "كانون الأول"
};

const WEEKDAYS_INDEFINITE_AR = {
  0: "أحد",
  1: "اثنين",
  2: "ثلاثاء",
  3: "أربعاء",
  4: "خميس",
  5: "جمعة",
  6: "سبت"
};

export const HOME_INDEX_FIELDS = [
  "id",
  "title",
  "type",
  "home_section",
  "temporal",
  "main",
  "execution_window",
  "schedule_mode",
  "schedule_anchor",
  "hero_eligible",
  "entry_kind",
  "content_status",
  "requires_wudu",
  "canonical_id"
];

export const HOME_INDEX_OMITTED_FIELDS = [
  "about",
  "book",
  "category",
  "tags",
  "subtemporal",
  "verification_tier",
  "verification_status",
  "calendar_rules"
];

const DAILY_OR_WEEKLY_TEMPORALS = new Set([
  "يومي / أوقات اليوم",
  "أسبوعي / أيام الأسبوع"
]);

const NOCTURNAL_ANCHORS = new Set(["sunset", "maghrib", "last_third", "midnight"]);

export function compactExecutionWindow(ew) {
  if (!ew || typeof ew !== "object") return ew;
  const out = {};
  const needsExplicitZeroStartOffset =
    Array.isArray(ew.prayer_triggers) &&
    ew.prayer_triggers.length > 0 &&
    ew.trigger_position !== "during";
  const needsExplicitFalseIsEve = NOCTURNAL_ANCHORS.has(ew.start_anchor);
  for (const [k, v] of Object.entries(ew)) {
    if (k === "start_offset_mins" && v === 0 && !needsExplicitZeroStartOffset) continue;
    if (k === "end_offset_mins" && v === 0) continue;
    if (k === "is_eve" && v === false && !needsExplicitFalseIsEve) continue;
    if (k === "windows" && Array.isArray(v)) {
      out.windows = v.map(sub => {
        if (!sub || typeof sub !== "object") return sub;
        const subOut = {};
        const subNeedsFalseIsEve = NOCTURNAL_ANCHORS.has(sub.start_anchor);
        for (const [sk, sv] of Object.entries(sub)) {
          if (sk === "start_offset_mins" && sv === 0) continue;
          if (sk === "end_offset_mins" && sv === 0) continue;
          if (sk === "is_eve" && sv === false && !subNeedsFalseIsEve) continue;
          subOut[sk] = sv;
        }
        return subOut;
      });
      continue;
    }
    out[k] = v;
  }
  return out;
}

export function buildHomeIndex(fullItems, hijriDayBuckets) {
  const bucketIds = collectBucketIds(hijriDayBuckets);
  const fullById = new Map(fullItems.map(item => [item.id, item]));
  const includedIds = new Set();

  for (const item of fullItems) {
    if (item.schedule_mode === "excluded") continue;
    const ew = item.execution_window || {};
    const isNonAnytime = ew.recurrence !== "anytime";
    const isDailyOrWeekly = DAILY_OR_WEEKLY_TEMPORALS.has(item.temporal);
    const hasScheduleMode = Boolean(item.schedule_mode) && item.schedule_mode !== "unscheduled";
    const hasCalendarRules = Array.isArray(item.calendar_rules) && item.calendar_rules.length > 0;
    const isInBuckets = bucketIds.has(item.id);
    if (isNonAnytime || isDailyOrWeekly || hasScheduleMode || hasCalendarRules || isInBuckets) {
      includedIds.add(item.id);
    }
  }

  // Pull in any canonical_id targets referenced by included records (closure)
  let added = true;
  while (added) {
    added = false;
    for (const id of Array.from(includedIds)) {
      const item = fullById.get(id);
      if (item && Number.isInteger(item.canonical_id) && fullById.has(item.canonical_id) && !includedIds.has(item.canonical_id)) {
        includedIds.add(item.canonical_id);
        added = true;
      }
    }
  }

  const mafatihHomeIndex = [];
  for (const item of fullItems) {
    if (!includedIds.has(item.id)) continue;
    const homeRecord = {};
    for (const field of HOME_INDEX_FIELDS) {
      const val = item[field];
      if (val === undefined) continue;
      if (field === "requires_wudu" && val === false) continue;
      if (field === "hero_eligible" && val === false) continue;
      if (field === "schedule_anchor" && val === null) continue;
      if (field === "content_status" && val === "complete") continue;
      if (field === "entry_kind" && val === "practice") continue;
      homeRecord[field] = field === "execution_window" ? compactExecutionWindow(val) : val;
    }
    mafatihHomeIndex.push(homeRecord);
  }
  return mafatihHomeIndex;
}

function toArabicDigits(value) {
  return String(value).replace(/[\u0660-\u0669\u06F0-\u06F9]/g, ch => {
    const code = ch.codePointAt(0);
    return String(code >= 0x06F0 ? code - 0x06F0 : code - 0x0660);
  });
}

function isSaharWindow(ew) {
  return ew.is_eve === true && ew.start_anchor === "last_third" && ew.end_anchor === "next_fajr";
}

function hasMaghribToIshaNightWindow(ew) {
  if (ew.start_anchor === "maghrib" && ew.end_anchor === "isha") return true;
  return Array.isArray(ew.windows) && ew.windows.some(
    w => w && w.phase === "night" && w.start_anchor === "maghrib" && w.end_anchor === "isha"
  );
}

/**
 * Curated occasion labels that carry named liturgical context (e.g., Laylat al-Ragha'ib,
 * Laylat al-Qadr, al-Mab'ath) are preserved only when their phase matches execution_window.
 */
function isCuratedPhaseConsistentLabel(ew, existingLabel) {
  if (typeof existingLabel !== "string" || !existingLabel.startsWith("سنوي • ")) return false;
  if (ew.is_eve === true && ew.hijri_month === 7 && ew.weekday_occurrence === 1 && Array.isArray(ew.weekdays) && ew.weekdays[0] === 5) {
    return existingLabel === "سنوي • أول ليلة جمعة من شهر رجب (ليلة الرغائب)";
  }
  if (ew.include_eve === true && ew.hijri_month === 7 && ew.hijri_day === 27) {
    return existingLabel === "سنوي • ليلة ويوم المبعث النبوي (27 رجب)";
  }
  if (ew.is_eve === true && ew.hijri_month === 9 && ew.hijri_day === 23) {
    return existingLabel === "سنوي • ليلة 23 من شهر رمضان المبارك (ليلة القدر)";
  }
  if (
    ew.solar_month === 4 &&
    ew.solar_day === undefined &&
    (
      ew.solar_range === undefined ||
      (
        ew.solar_range.start_month === 4 &&
        ew.solar_range.start_day === 14 &&
        ew.solar_range.end_month === 5 &&
        ew.solar_range.end_day === 13
      )
    )
  ) {
    return existingLabel === "سنوي • شهر نيسان الرومي (14 نيسان – 13 أيار بالتقويم الشمسي)";
  }
  return false;
}

const PRAYER_NAME_AR = {
  fajr: "الفجر",
  dhuhr: "الظهر",
  asr: "العصر",
  maghrib: "المغرب",
  isha: "العشاء"
};

const ALL_FIVE_PRAYERS = ["fajr", "dhuhr", "asr", "maghrib", "isha"];

function formatPrayerTriggerSuffixAr(ew) {
  if (!ew || !Array.isArray(ew.prayer_triggers) || ew.prayer_triggers.length === 0) {
    return "";
  }
  const posWord = ew.trigger_position === "before" ? "قبل" : (ew.trigger_position === "during" ? "أثناء" : "بعد");
  const hasAllFive = ALL_FIVE_PRAYERS.every(p => ew.prayer_triggers.includes(p));
  if (hasAllFive) {
    return ` (${posWord} كل صلاة مفروضة)`;
  }
  const names = ew.prayer_triggers.map(p => PRAYER_NAME_AR[p]).filter(Boolean);
  if (names.length === 0) return "";
  if (names.length === 1) {
    return ` (${posWord} صلاة ${names[0]})`;
  }
  return ` (${posWord} صلاة ${names.join(" و")})`;
}

/**
 * Programmatically derives a phase-accurate, grammatically correct Arabic timing label
 * for an annual execution_window record.
 */
export function deriveAnnualLabelAr(ew, existingLabel = "") {
  if (!ew || ew.recurrence !== "annual") {
    return existingLabel || ew?.label_ar || "";
  }

  if (isCuratedPhaseConsistentLabel(ew, existingLabel)) {
    return existingLabel;
  }

  const triggerSuffix = formatPrayerTriggerSuffixAr(ew);
  const baseLabel = deriveAnnualBaseLabelAr(ew);
  return `${baseLabel}${triggerSuffix}`;
}

function deriveAnnualBaseLabelAr(ew) {
  const isEve = ew.is_eve === true;
  const incEve = ew.include_eve === true;

  // Solar calendar entries
  if (
    ew.solar_range &&
    Number.isInteger(ew.solar_range.start_month) &&
    Number.isInteger(ew.solar_range.start_day) &&
    Number.isInteger(ew.solar_range.end_month) &&
    Number.isInteger(ew.solar_range.end_day)
  ) {
    const startMonth = SOLAR_MONTHS_AR[ew.solar_range.start_month];
    const endMonth = SOLAR_MONTHS_AR[ew.solar_range.end_month];
    if (!startMonth || !endMonth) {
      throw new Error(`Unknown solar_range month: ${JSON.stringify(ew.solar_range)}`);
    }
    return `سنوي • ${toArabicDigits(ew.solar_range.start_day)} ${startMonth} – ${toArabicDigits(ew.solar_range.end_day)} ${endMonth} (التقويم الشمسي)`;
  }
  if (Number.isInteger(ew.solar_month)) {
    const solarMonth = SOLAR_MONTHS_AR[ew.solar_month];
    if (!solarMonth) throw new Error(`Unknown solar_month: ${ew.solar_month}`);
    if (Number.isInteger(ew.solar_day)) {
      return `سنوي • ${toArabicDigits(ew.solar_day)} ${solarMonth} (التقويم الشمسي)`;
    }
    return `سنوي • شهر ${solarMonth} (التقويم الشمسي)`;
  }

  // Multi-date annual entries (e.g., ID 128 last night of Shaban + 1st night of Ramadan; ID 261 Eid al-Fitr & Eid al-Adha)
  if (Array.isArray(ew.dates) && ew.dates.length > 0) {
    const parts = ew.dates.map(spec => {
      const monthName = HIJRI_MONTHS_GENITIVE[spec.hijri_month];
      if (!monthName) throw new Error(`Unknown hijri_month in dates[]: ${spec.hijri_month}`);
      if (spec.hijri_last_day) {
        if (isEve) return `آخر ليلة من شهر ${monthName}`;
        if (incEve) return `آخر يوم وليلة من شهر ${monthName}`;
        return `آخر يوم من شهر ${monthName}`;
      }
      if (Number.isInteger(spec.hijri_day)) {
        const dayAr = toArabicDigits(spec.hijri_day);
        if (isEve) return `ليلة ${dayAr} ${monthName}`;
        if (incEve) return `ليلة ويوم ${dayAr} ${monthName}`;
        return `${dayAr} ${monthName}`;
      }
      throw new Error(`Unsupported date spec in dates[]: ${JSON.stringify(spec)}`);
    });
    return `سنوي • ${parts.join(" و")}`;
  }

  const monthName = HIJRI_MONTHS_GENITIVE[ew.hijri_month];
  if (!monthName) {
    throw new Error(`Annual execution_window missing valid hijri_month: ${JSON.stringify(ew)}`);
  }

  // Entire Hijri month
  if (ew.all_month === true) {
    if (isSaharWindow(ew)) {
      return `سنوي • أسحار شهر ${monthName} (من الثلث الأخير حتى الفجر)`;
    }
    if (isEve) {
      return `سنوي • طوال ليالي شهر ${monthName}`;
    }
    if (incEve) {
      return `سنوي • طوال أيام وليالي شهر ${monthName}`;
    }
    if (Array.isArray(ew.eve_dates) && ew.eve_dates.length > 0) {
      const eveParts = ew.eve_dates.map(spec => {
        const eveMonthName = HIJRI_MONTHS_GENITIVE[spec.hijri_month];
        if (!eveMonthName) throw new Error(`Unknown hijri_month in eve_dates[]: ${spec.hijri_month}`);
        if (spec.hijri_last_day) {
          return `آخر ليلة من شهر ${eveMonthName}`;
        }
        if (Number.isInteger(spec.hijri_day)) {
          return `ليلة ${toArabicDigits(spec.hijri_day)} ${eveMonthName}`;
        }
        throw new Error(`Unsupported date spec in eve_dates[]: ${JSON.stringify(spec)}`);
      });
      return `سنوي • طوال أيام شهر ${monthName} و${eveParts.join(" و")}`;
    }
    return `سنوي • طوال أيام شهر ${monthName}`;
  }

  // Last day / last night of a Hijri month
  if (ew.hijri_last_day === true) {
    if (isEve) {
      return `سنوي • آخر ليلة من شهر ${monthName}`;
    }
    if (incEve) {
      return `سنوي • آخر يوم وليلة من شهر ${monthName}`;
    }
    return `سنوي • آخر يوم من شهر ${monthName}`;
  }

  // Hijri month + weekday (e.g., every Sunday of Dhu al-Qadah, first Friday eve of Rajab)
  if (Array.isArray(ew.weekdays) && ew.weekdays.length === 1) {
    const dayName = WEEKDAYS_INDEFINITE_AR[ew.weekdays[0]];
    if (!dayName) throw new Error(`Unknown weekday: ${ew.weekdays[0]}`);
    if (ew.weekday_occurrence === 1) {
      if (isEve) return `سنوي • أول ليلة ${dayName} من شهر ${monthName}`;
      if (incEve) return `سنوي • أول ليلة ويوم ${dayName} من شهر ${monthName}`;
      return `سنوي • أول يوم ${dayName} من شهر ${monthName}`;
    }
    if (isEve) return `سنوي • كل ليلة ${dayName} من شهر ${monthName}`;
    if (incEve) return `سنوي • كل ليلة ويوم ${dayName} من شهر ${monthName}`;
    return `سنوي • كل يوم ${dayName} من شهر ${monthName}`;
  }

  // Range of Hijri days in a month (e.g., 13–15 Ramadan, 1–10 Dhu al-Hijjah)
  if (ew.hijri_day_range && Number.isInteger(ew.hijri_day_range.start) && Number.isInteger(ew.hijri_day_range.end)) {
    const startAr = toArabicDigits(ew.hijri_day_range.start);
    const endAr = toArabicDigits(ew.hijri_day_range.end);
    if (isEve) {
      const intervalSuffix = hasMaghribToIshaNightWindow(ew) ? " (ما بين المغرب والعشاء)" : "";
      return `سنوي • ليالي ${startAr} إلى ${endAr} ${monthName}${intervalSuffix}`;
    }
    if (incEve) {
      return `سنوي • أيام وليالي ${startAr} إلى ${endAr} ${monthName}`;
    }
    return `سنوي • من ${startAr} إلى ${endAr} ${monthName}`;
  }

  // Explicit list of Hijri days (e.g., 19, 21, 23 Ramadan)
  if (Array.isArray(ew.hijri_days) && ew.hijri_days.length > 0) {
    const daysAr = ew.hijri_days.map(toArabicDigits).join("، ");
    if (isEve) {
      return `سنوي • ليالي ${daysAr} من شهر ${monthName}`;
    }
    if (incEve) {
      return `سنوي • أيام وليالي ${daysAr} من شهر ${monthName}`;
    }
    return `سنوي • أيام ${daysAr} من شهر ${monthName}`;
  }

  // Single Hijri day
  if (Number.isInteger(ew.hijri_day)) {
    const dayAr = toArabicDigits(ew.hijri_day);
    if (isEve) {
      return `سنوي • ليلة ${dayAr} ${monthName}`;
    }
    if (incEve) {
      return `سنوي • ليلة ويوم ${dayAr} ${monthName}`;
    }
    return `سنوي • ${dayAr} ${monthName}`;
  }

  throw new Error(`Unsupported annual execution_window shape: ${JSON.stringify(ew)}`);
}

const EMBEDDED_ANNUAL_LABEL_PREFIX = "(سنوي • ";

/**
 * Extracts embedded `(سنوي • ...)` timing label spans from guide text using
 * balanced-parenthesis scanning so nested parentheses (e.g., `(التقويم الشمسي)`
 * or `(من الثلث الأخير حتى الفجر)`) are preserved intact.
 */
export function extractEmbeddedAnnualTimingSpans(text) {
  if (typeof text !== "string" || !text.includes(EMBEDDED_ANNUAL_LABEL_PREFIX)) {
    return [];
  }
  const spans = [];
  let pos = 0;
  while (pos < text.length) {
    const start = text.indexOf(EMBEDDED_ANNUAL_LABEL_PREFIX, pos);
    if (start === -1) break;
    let depth = 0;
    let end = -1;
    for (let i = start; i < text.length; i++) {
      if (text[i] === "(") {
        depth++;
      } else if (text[i] === ")") {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    if (end !== -1) {
      spans.push({
        start,
        end: end + 1,
        label: text.slice(start + 1, end),
        unclosed: false
      });
      pos = end + 1;
    } else {
      spans.push({
        start,
        end: -1,
        label: text.slice(start + 1),
        unclosed: true
      });
      break;
    }
  }
  return spans;
}

function syncRuleEveFlags(rule, ew) {
  const out = {};
  for (const [k, v] of Object.entries(rule)) {
    if (k === "is_eve" || k === "include_eve") continue;
    out[k] = v;
  }
  if (ew.is_eve === true) {
    out.is_eve = true;
  } else if (ew.include_eve === true) {
    out.is_eve = false;
    out.include_eve = true;
  } else if (ew.phase === "both" && rule.is_eve === true) {
    out.is_eve = true;
  }
  return out;
}

function compactCalendarRule(rule) {
  const out = {};
  for (const [k, v] of Object.entries(rule)) {
    if (k === "is_eve" && v === false) continue;
    out[k] = v;
  }
  return out;
}

function compareCompositeKeys(a, b) {
  const pa = a.split(/[-.]+/).map(Number);
  const pb = b.split(/[-.]+/).map(Number);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? -1;
    const vb = pb[i] ?? -1;
    if (va !== vb) return va - vb;
  }
  return a.localeCompare(b);
}

function compactPhaseBucket(bucket) {
  if (!bucket || typeof bucket !== "object") return null;
  const eve = Array.isArray(bucket.eve_after_sunset) && bucket.eve_after_sunset.length > 0
    ? [...bucket.eve_after_sunset].sort((a, b) => a - b)
    : null;
  const day = Array.isArray(bucket.daytime) && bucket.daytime.length > 0
    ? [...bucket.daytime].sort((a, b) => a - b)
    : null;
  if (!eve && !day) return null;
  const out = {};
  if (eve) out.eve_after_sunset = eve;
  if (day) out.daytime = day;
  return out;
}

function sortBucketMap(map) {
  const sorted = {};
  for (const key of Object.keys(map).sort(compareCompositeKeys)) {
    const entry = compactPhaseBucket(map[key]);
    if (entry) sorted[key] = entry;
  }
  return sorted;
}

const EW_ANCHOR_TO_SCHEDULE_ANCHOR = Object.freeze({
  fajr: "fajr",
  sunrise: "sunrise",
  dhuhr: "dhuhr",
  asr: "asr",
  sunset: "sunset",
  maghrib: "maghrib",
  isha: "isha",
  midnight: "layl",
  last_third: "sahar",
  day_hour: "day_hour"
});

function isGenericAllDayWindow(startAnchor, endAnchor) {
  return (startAnchor === "sunrise" || startAnchor === "fajr") && endAnchor === "sunset";
}

function isGenericFullNightWindow(startAnchor, endAnchor) {
  return startAnchor === "sunset" && endAnchor === "next_fajr";
}

function derivePeriodicScheduleMeta(ew) {
  if (!ew || typeof ew !== "object") return null;
  if (Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0) {
    const anchor = EW_ANCHOR_TO_SCHEDULE_ANCHOR[ew.prayer_triggers[0]] || "dhuhr";
    return { mode: "timed", anchor };
  }
  if (isSaharWindow(ew)) {
    return { mode: "timed", anchor: "sahar" };
  }
  if (hasMaghribToIshaNightWindow(ew)) {
    return { mode: "timed", anchor: "maghrib" };
  }
  if (Array.isArray(ew.windows) && ew.windows.length > 0) {
    for (const w of ew.windows) {
      if (!w || !w.start_anchor || !w.end_anchor) continue;
      if (isGenericAllDayWindow(w.start_anchor, w.end_anchor) || isGenericFullNightWindow(w.start_anchor, w.end_anchor)) {
        continue;
      }
      const anchor = EW_ANCHOR_TO_SCHEDULE_ANCHOR[w.start_anchor];
      if (anchor) {
        return { mode: "timed", anchor };
      }
    }
  }
  if (ew.is_eve === true && isGenericFullNightWindow(ew.start_anchor, ew.end_anchor)) {
    return { mode: "timed", anchor: "layl" };
  }
  if (ew.start_anchor && !isGenericAllDayWindow(ew.start_anchor, ew.end_anchor)) {
    const anchor = EW_ANCHOR_TO_SCHEDULE_ANCHOR[ew.start_anchor];
    if (anchor) {
      return { mode: "timed", anchor };
    }
  }
  return { mode: "anytime", anchor: null };
}

function buildDerivedArtifacts(fullItems) {
  const mafatihIndex = [];
  const calendarSchedule = {};
  const rawBuckets = createEmptyBuckets();

  let derivedAnnualLabels = 0;
  let syncedGuideTimingLabels = 0;

  for (const item of fullItems) {
    const id = item.id;
    const idStr = String(id);
    const ew = item.execution_window;
    if (!ew || typeof ew !== "object") {
      throw new Error(`ID ${id}: missing execution_window in data/mafatih_full.json`);
    }

    if (ew.recurrence === "annual") {
      const nextLabel = deriveAnnualLabelAr(ew, ew.label_ar);
      if (ew.label_ar !== nextLabel) {
        ew.label_ar = nextLabel;
        derivedAnnualLabels++;
      }
    }

    const isNonPracticeNote = item.entry_kind === "structural_note" || item.entry_kind === "reference_note";

    if (
      !isNonPracticeNote &&
      item.schedule_mode !== "excluded" &&
      (ew.recurrence === "annual" || ew.recurrence === "monthly")
    ) {
      const derivedSchedule = derivePeriodicScheduleMeta(ew);
      if (derivedSchedule) {
        item.schedule_mode = derivedSchedule.mode;
        item.schedule_anchor = derivedSchedule.anchor;
      }
    }

    if (!isNonPracticeNote && Array.isArray(item.calendar_rules)) {
      item.calendar_rules = item.calendar_rules.map(rule => syncRuleEveFlags(rule, ew));
      calendarSchedule[idStr] = item.calendar_rules.map(compactCalendarRule);
    }

    const idxRecord = {};
    for (const field of INDEX_FIELDS) {
      const val = item[field];
      if (val === undefined) continue;
      if (field === "requires_wudu" && val === false) continue;
      if (field === "content_status" && val === "complete") continue;
      if (field === "entry_kind" && val === "practice") continue;
      idxRecord[field] = val;
    }
    if (
      typeof item.execution_window?.recurrence === "string" &&
      item.execution_window.recurrence &&
      item.execution_window.recurrence !== "anytime"
    ) {
      idxRecord.recurrence = item.execution_window.recurrence;
    }
    mafatihIndex.push(idxRecord);

    // Explicit exclusion: structural_note and reference_note entries are excluded from hijri_day_buckets.json
    if (isNonPracticeNote || !Array.isArray(item.calendar_rules)) {
      continue;
    }

    indexRulesIntoBuckets(rawBuckets, id, item.calendar_rules);
  }

  const hijriDayBuckets = { version: 1 };
  const bucketSections = [
    ["hijri", sortBucketMap(rawBuckets.hijri)],
    ["hijri_month", sortBucketMap(rawBuckets.hijri_month)],
    ["hijri_last_day", sortBucketMap(rawBuckets.hijri_last_day)],
    ["monthly_day", sortBucketMap(rawBuckets.monthly_day)],
    ["monthly_last_day", compactPhaseBucket(rawBuckets.monthly_last_day)],
    ["weekday", sortBucketMap(rawBuckets.weekday)],
    ["hijri_month_weekday", sortBucketMap(rawBuckets.hijri_month_weekday)],
    ["hijri_month_weekday_occ", sortBucketMap(rawBuckets.hijri_month_weekday_occ)],
    ["solar_date", sortBucketMap(rawBuckets.solar_date)],
    ["solar_month", sortBucketMap(rawBuckets.solar_month)],
    ["solar_range", sortBucketMap(rawBuckets.solar_range)]
  ];
  for (const [sectionKey, sectionVal] of bucketSections) {
    if (sectionVal && Object.keys(sectionVal).length > 0) {
      hijriDayBuckets[sectionKey] = sectionVal;
    }
  }

  const mafatihHomeIndex = buildHomeIndex(fullItems, hijriDayBuckets);

  return {
    fullItems,
    mafatihIndex,
    mafatihHomeIndex,
    calendarSchedule,
    hijriDayBuckets,
    derivedAnnualLabels,
    syncedGuideTimingLabels
  };
}

export const CHUNK_SIZE = DETAIL_CHUNK_STEP;

export function buildDetailChunks(fullItems) {
  const chunkMap = new Map();
  for (let i = 0; i < REQUIRED_DETAIL_CHUNK_FILES.length; i++) {
    chunkMap.set(i, {});
  }
  const sortedItems = [...fullItems].sort((a, b) => a.id - b.id);
  for (const item of sortedItems) {
    const chunkNum = Math.floor(item.id / CHUNK_SIZE);
    if (!chunkMap.has(chunkNum)) {
      chunkMap.set(chunkNum, {});
    }
    const record = {};
    for (const field of DETAIL_CHUNK_FIELDS) {
      if (field === "timing_label") {
        const label = typeof item.execution_window?.label_ar === "string" ? item.execution_window.label_ar.trim() : "";
        if (label) record.timing_label = label;
        continue;
      }
      const val = item[field];
      if (val === undefined) continue;
      if (field === "requires_wudu" && val === false) continue;
      if (field === "content_status" && val === "complete") continue;
      if (field === "entry_kind" && val === "practice") continue;
      if (field === "verification_status" && val === "verified") continue;
      record[field] = val;
    }
    record.arabic_text = item.arabic_text ?? "";
    if (item.about !== undefined) record.about = item.about;
    if (item.guide !== undefined) record.guide = item.guide;
    if (item.fadila !== undefined) record.fadila = item.fadila;
    if (item.after_ziyarah !== undefined) record.after_ziyarah = item.after_ziyarah;
    record.book = item.book ?? "";
    record.part = item.part ?? "";
    if (item.primary_source_note !== undefined) {
      record.primary_source_note = item.primary_source_note;
    }
    if (item.subtemporal !== undefined) {
      record.subtemporal = item.subtemporal;
    }
    record.citations = Array.isArray(item.citations)
      ? item.citations.map(projectCompactCitation)
      : [];
    chunkMap.get(chunkNum)[String(item.id)] = record;
  }
  return chunkMap;
}

function runBuild() {
  const full = readJson("data/mafatih_full.json");
  const manifest = readJson("data/catalog_manifest.json");

  const {
    fullItems,
    mafatihIndex,
    mafatihHomeIndex,
    calendarSchedule,
    hijriDayBuckets,
    derivedAnnualLabels,
    syncedGuideTimingLabels
  } = buildDerivedArtifacts(full);

  const detailChunks = buildDetailChunks(fullItems);

  let hijriMonths = null;
  const existingSchedulePath = repoPath("data/calendar_schedule.json");
  const legacyHijriMonthsPath = repoPath("data/hijri_months.json");
  if (existsSync(existingSchedulePath)) {
    const existingSchedule = readJson("data/calendar_schedule.json");
    if (existingSchedule && typeof existingSchedule === "object" && existingSchedule.hijri_months) {
      hijriMonths = existingSchedule.hijri_months;
    }
  }
  if (!hijriMonths && existsSync(legacyHijriMonthsPath)) {
    hijriMonths = readJson("data/hijri_months.json");
  }
  if (!hijriMonths || typeof hijriMonths !== "object") {
    throw new Error("Missing hijri_months table in data/calendar_schedule.json or data/hijri_months.json");
  }

  const unifiedCalendarSchedule = {
    rules: calendarSchedule,
    buckets: hijriDayBuckets,
    hijri_months: hijriMonths
  };

  writeFileSync(repoPath("data/mafatih_full.json"), JSON.stringify(fullItems), "utf8");
  writeFileSync(repoPath("data/mafatih_index.json"), JSON.stringify(mafatihIndex), "utf8");
  writeFileSync(repoPath("data/mafatih_home_index.json"), JSON.stringify(mafatihHomeIndex), "utf8");
  writeFileSync(repoPath("data/calendar_schedule.json"), JSON.stringify(unifiedCalendarSchedule), "utf8");

  mkdirSync(repoPath("data/details"), { recursive: true });
  const expectedChunkFiles = new Set();
  const chunkNums = Array.from(detailChunks.keys()).sort((a, b) => a - b);
  for (const chunkNum of chunkNums) {
    const rel = `data/details/chunk_${chunkNum}.json`;
    expectedChunkFiles.add(rel);
    writeFileSync(
      repoPath(rel),
      JSON.stringify(detailChunks.get(chunkNum)),
      "utf8"
    );
  }
  for (const existing of walkFiles("data/details")) {
    if (existing.endsWith(".json") && !expectedChunkFiles.has(existing)) {
      unlinkSync(repoPath(existing));
    }
  }

  const discoveredDetailChunks = listDataShardChunks("details", { stripDataPrefix: true });
  const { fileCount: manifestFiles } = rebuildCatalogManifest({
    manifest,
    requiredFiles: REQUIRED_MANIFEST_FILES,
    discoveredChunks: discoveredDetailChunks
  });

  return {
    recordCount: fullItems.length,
    homeRecordCount: mafatihHomeIndex.length,
    chunkCount: chunkNums.length,
    scheduledCount: Object.keys(calendarSchedule).length,
    derivedAnnualLabels,
    syncedGuideTimingLabels,
    manifestFiles
  };
}

export function syncCitations() {
  const sources = readJson("data/sources_catalog.json");
  const full = readJson("data/mafatih_full.json");
  const manifest = readJson("data/catalog_manifest.json");
  const sourceById = new Map(sources.map(src => [src.source_id, src]));
  const chunkFiles = listDataShardChunks("details");
  const chunkDataByNum = new Map();
  const dirtyChunks = new Set();
  for (const rel of chunkFiles) {
    const num = Number(rel.match(/chunk_(\d+)\.json$/)[1]);
    chunkDataByNum.set(num, { rel, data: readJson(rel) });
  }

  let updatedFullCount = 0;
  let updatedChunkRecords = 0;
  for (const item of full) {
    const idStr = String(item.id);
    if (typeof item.verification_status !== "string" || !item.verification_status) {
      throw new Error(`ID ${idStr}: missing verification_status in data/mafatih_full.json`);
    }
    if (!Array.isArray(item.citations)) {
      throw new Error(`ID ${idStr}: data/mafatih_full.json entry missing citations array`);
    }
    const expandedCitations = item.citations.map((c, idx) => expandCitation(c, sourceById, idStr, idx));
    const compactCitations = expandedCitations.map(projectCompactCitation);
    const chunkNum = Math.floor(item.id / DETAIL_CHUNK_STEP);
    const computedTier = computeVerificationTier(
      item.verification_status,
      expandedCitations,
      item.entry_kind === "structural_note",
      sourceById
    );
    if (item.verification_tier !== computedTier || JSON.stringify(item.citations ?? []) !== JSON.stringify(expandedCitations)) {
      item.verification_tier = computedTier;
      item.citations = expandedCitations;
      updatedFullCount++;
    }
    const chunkEntry = chunkDataByNum.get(chunkNum);
    if (!chunkEntry || !chunkEntry.data[idStr]) {
      throw new Error(`ID ${idStr}: missing from data/details/chunk_${chunkNum}.json`);
    }
    const detail = chunkEntry.data[idStr];
    const expectedDetailStatus = item.verification_status === "verified" ? undefined : item.verification_status;
    if (
      detail.verification_status !== expectedDetailStatus ||
      (expectedDetailStatus === undefined && "verification_status" in detail) ||
      detail.verification_tier !== computedTier ||
      JSON.stringify(detail.citations ?? null) !== JSON.stringify(compactCitations)
    ) {
      if (expectedDetailStatus === undefined) delete detail.verification_status;
      else detail.verification_status = expectedDetailStatus;
      detail.verification_tier = computedTier;
      detail.citations = compactCitations;
      dirtyChunks.add(chunkNum);
      updatedChunkRecords++;
    }
  }

  if (updatedFullCount > 0) {
    writeFileSync(repoPath("data/mafatih_full.json"), JSON.stringify(full, null, 2) + "\n", "utf8");
  }
  for (const chunkNum of dirtyChunks) {
    const { rel, data } = chunkDataByNum.get(chunkNum);
    writeFileSync(repoPath(rel), JSON.stringify(data), "utf8");
  }
  const { fileCount: manifestFiles, updated: manifestUpdated } = rebuildCatalogManifest({
    manifest,
    requiredFiles: REQUIRED_MANIFEST_FILES,
    discoveredChunks: chunkFiles.map(rel => rel.slice("data/".length)),
    writeIfChanged: true
  });
  return { recordCount: full.length, updatedFullCount, updatedChunkRecords, dirtyChunkCount: dirtyChunks.size, manifestFiles, manifestUpdated };
}

if (isDirectExecution(import.meta.url)) {
  if (process.argv.includes("--sync-citations")) {
    const summary = syncCitations();
    console.log(
      `[SYNC OK] ${summary.recordCount} records checked -> ` +
      `mafatih_full.json (${summary.updatedFullCount} updated), ` +
      `combined detail chunks (${summary.updatedChunkRecords} records across ${summary.dirtyChunkCount} chunk(s)), ` +
      `catalog_manifest.json (${summary.manifestFiles} SHA-256 prefixes${summary.manifestUpdated ? ", updated" : ", unchanged"})`
    );
  } else {
    const summary = runBuild();
    console.log(
      `[BUILD OK] ${summary.recordCount} records -> mafatih_index.json, ` +
      `mafatih_home_index.json (${summary.homeRecordCount} rows), ` +
      `${summary.chunkCount} combined detail chunks, ` +
      `calendar_schedule.json (${summary.scheduledCount} rules + buckets + hijri_months), ` +
      `catalog_manifest.json (${summary.manifestFiles} SHA-256 prefixes); ` +
      `${summary.derivedAnnualLabels} annual label_ar updated, ` +
      `${summary.syncedGuideTimingLabels} guide.performance labels synced`
    );
  }
}
