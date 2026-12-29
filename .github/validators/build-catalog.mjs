/**
 * Unified catalog & devotional tag builder.
 * CLI modes:
 *   --timing (default) : rebuilds mafatih_index.json, mafatih_home_index.json, combined detail chunks, calendar_schedule.json, and catalog_manifest.json
 *   --sync-citations   : syncs verification_tier & compact citations across mafatih_full.json, detail chunks, and catalog_manifest.json
 *   --tags             : rebuilds deterministic devotional tags in data/mafatih_full.json
 */
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import {
  collectBucketIds,
  createEmptyBuckets,
  DETAIL_CHUNK_FIELDS,
  DETAIL_CHUNK_STEP,
  INDEX_FIELDS,
  indexRulesIntoBuckets,
  isDirectExecution,
  listDataShardChunks,
  readJson,
  repoPath,
  REQUIRED_DETAIL_CHUNK_FILES,
  REQUIRED_MANIFEST_FILES,
  sha256Prefix32,
  walkFiles
} from "./lib/harness.mjs";
import { getCanonicalShelf, isCompositeBleedMain, normArSearch } from "../../assets/js/search-helpers.js";
import { isClockStandaloneTimedDeed } from "../../assets/js/alert-rules.js";

function rebuildCatalogManifest({
  manifest,
  requiredFiles = [],
  discoveredChunks = [],
  writeIfChanged = false
}) {
  const manifestFileList = Array.from(new Set([...requiredFiles, ...discoveredChunks]));
  const nextFiles = {};
  for (const fname of manifestFileList) {
    nextFiles[fname] = sha256Prefix32(repoPath("data", fname));
  }
  const nextManifest = {
    version: manifest.version,
    files: nextFiles
  };
  const nextManifestRaw = JSON.stringify(nextManifest);
  const manifestPath = repoPath("data/catalog_manifest.json");
  if (writeIfChanged) {
    const prevManifestRaw = existsSync(manifestPath) ? readFileSync(manifestPath, "utf8") : "";
    const updated = nextManifestRaw !== prevManifestRaw;
    if (updated) {
      writeFileSync(manifestPath, nextManifestRaw, "utf8");
    }
    return { manifest: nextManifest, fileCount: manifestFileList.length, updated };
  }
  writeFileSync(manifestPath, nextManifestRaw, "utf8");
  return { manifest: nextManifest, fileCount: manifestFileList.length, updated: true };
}

// --- Timing Catalog & Citation Sync ---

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

export function buildTimedDeedsManifest(homeIndex) {
  if (!Array.isArray(homeIndex)) return [];
  const out = [];
  for (let i = 0; i < homeIndex.length; i++) {
    const it = homeIndex[i];
    if (!isClockStandaloneTimedDeed(it)) continue;
    out.push({
      id: it.id,
      title: it.title,
      execution_window: it.execution_window
    });
  }
  return out;
}

export const HOME_INDEX_FIELDS = [
  "id",
  "title",
  "type",
  "home_section",
  "temporal",
  "main",
  "about",
  "tags",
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
  "book",
  "category",
  "subtemporal",
  "verification_tier",
  "verification_status",
  "calendar_rules"
];

const HOME_ABOUT_BOILERPLATE_KEYWORDS = new Map([
  ["مجموعة أعمال وأذكار مأثورة", ["أعمال", "أذكار"]],
  ["دعاء مأثور من مفاتيح الجنان", ["دعاء"]],
  ["صلاة مستحبة مأثورة في مفاتيح الجنان", ["صلاة"]],
  ["زيارة مأثورة من مفاتيح الجنان", ["زيارة"]],
  ["تعقيب وذكر مأثور بعد الصلاة", ["تعقيب", "ذكر", "بعد الصلاة"]],
  ["ذكر وتسبيح مأثور من مفاتيح الجنان", ["ذكر", "تسبيح"]],
  ["صلوات مأثورة على المعصومين عليهم السلام", ["صلوات"]],
  ["بيان الفضائل والثواب المأثور", ["فضائل", "ثواب"]],
  ["تلاوة ومروية مأثورة من مفاتيح الجنان", ["تلاوة", "مروية"]],
  ["آداب وأحكام عبادية مأثورة", ["آداب", "أحكام"]]
]);

function getStrippedHomeAboutKeywords(item) {
  const about = typeof item?.about === "string" ? item.about.trim() : "";
  if (!about) return null;
  const title = typeof item?.title === "string" ? item.title.trim() : "";
  if (!title) return null;
  const suffix = `: ${title}.`;
  if (!about.endsWith(suffix)) return null;
  const prefix = about.slice(0, -suffix.length).trim();
  const staticKeywords = HOME_ABOUT_BOILERPLATE_KEYWORDS.get(prefix);
  if (staticKeywords) return staticKeywords;
  const main = typeof item?.main === "string" ? item.main.trim() : "";
  const type = typeof item?.type === "string" ? item.type.trim() : "";
  if (main) {
    if (type === "أدعية" && (prefix === `دعاء مأثور ${main}` || prefix === `دعاء مأثور في ${main}`)) {
      return ["دعاء"];
    }
    if (type === "صلوات ركعتية" && prefix === `صلاة مستحبة مأثورة في ${main}`) {
      return ["صلاة"];
    }
  }
  return null;
}

export function projectHomeIndexAbout(item) {
  const about = typeof item?.about === "string" ? item.about.trim() : "";
  if (!about) return undefined;
  if (getStrippedHomeAboutKeywords(item)) return undefined;
  return about;
}

export function projectHomeIndexTags(item) {
  const baseTags = Array.isArray(item?.tags) ? item.tags : [];
  const extra = projectHomeIndexAbout(item) === undefined ? getStrippedHomeAboutKeywords(item) : null;
  if (!extra || extra.length === 0) {
    return baseTags.length > 0 ? baseTags : undefined;
  }
  const seen = new Set(baseTags);
  const merged = [...baseTags];
  for (const kw of extra) {
    if (!seen.has(kw)) {
      seen.add(kw);
      merged.push(kw);
    }
  }
  return merged.length > 0 ? merged : undefined;
}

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
      if (field === "about") {
        const projectedAbout = projectHomeIndexAbout(item);
        if (projectedAbout !== undefined) homeRecord.about = projectedAbout;
        continue;
      }
      if (field === "tags") {
        const projectedTags = projectHomeIndexTags(item);
        if (projectedTags !== undefined) homeRecord.tags = projectedTags;
        continue;
      }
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

function derivePeriodicScheduleMeta(ew, item = null) {
  if (!ew || typeof ew !== "object") return null;
  if (item && item.home_section === "bedtime") {
    return { mode: "anytime", anchor: null };
  }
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

const COMPACT_FIELD_DEFAULTS = Object.freeze({
  requires_wudu: false,
  content_status: "complete",
  entry_kind: "practice"
});

const DETAIL_CHUNK_EXTRA_DEFAULTS = Object.freeze({
  verification_status: "verified"
});

function projectCompactField(record, item, field, extraDefaults = null) {
  const val = item[field];
  if (val === undefined) return;
  if (Object.hasOwn(COMPACT_FIELD_DEFAULTS, field) && val === COMPACT_FIELD_DEFAULTS[field]) return;
  if (extraDefaults && Object.hasOwn(extraDefaults, field) && val === extraDefaults[field]) return;
  record[field] = val;
}

function buildDerivedArtifacts(fullItems) {
  const mafatihIndex = [];
  const calendarSchedule = {};
  const rawBuckets = createEmptyBuckets();

  let derivedAnnualLabels = 0;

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
      const derivedSchedule = derivePeriodicScheduleMeta(ew, item);
      if (derivedSchedule) {
        item.schedule_mode = derivedSchedule.mode;
        item.schedule_anchor = derivedSchedule.anchor;
      }
    } else if (
      !isNonPracticeNote &&
      item.schedule_mode !== "excluded" &&
      item.home_section === "bedtime"
    ) {
      item.schedule_mode = "anytime";
      item.schedule_anchor = null;
    }

    if (!isNonPracticeNote && Array.isArray(item.calendar_rules)) {
      item.calendar_rules = item.calendar_rules.map(rule => syncRuleEveFlags(rule, ew));
      calendarSchedule[idStr] = item.calendar_rules.map(compactCalendarRule);
    }

    const idxRecord = {};
    for (const field of INDEX_FIELDS) {
      projectCompactField(idxRecord, item, field);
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
    derivedAnnualLabels
  };
}

export function buildDetailChunks(fullItems) {
  const chunkMap = new Map();
  for (let i = 0; i < REQUIRED_DETAIL_CHUNK_FILES.length; i++) {
    chunkMap.set(i, {});
  }
  const sortedItems = [...fullItems].sort((a, b) => a.id - b.id);
  for (const item of sortedItems) {
    const chunkNum = Math.floor(item.id / DETAIL_CHUNK_STEP);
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
      projectCompactField(record, item, field, DETAIL_CHUNK_EXTRA_DEFAULTS);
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
    derivedAnnualLabels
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

  const timedDeedsManifest = buildTimedDeedsManifest(mafatihHomeIndex);

  writeFileSync(repoPath("data/mafatih_full.json"), JSON.stringify(fullItems), "utf8");
  writeFileSync(repoPath("data/mafatih_index.json"), JSON.stringify(mafatihIndex), "utf8");
  writeFileSync(repoPath("data/mafatih_home_index.json"), JSON.stringify(mafatihHomeIndex), "utf8");
  writeFileSync(repoPath("worker/timed-deeds-manifest.json"), JSON.stringify(timedDeedsManifest), "utf8");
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
    manifestFiles
  };
}

function syncCitations() {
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

// --- Devotional Tags Builder ---

export const MAX_TAGS = 10;

export const HIJRI_MONTH_TAGS = Object.freeze({
  1: "شهر محرم",
  2: "شهر صفر",
  3: "ربيع الأول",
  4: "ربيع الآخر",
  5: "جمادى الأولى",
  6: "جمادى الآخرة",
  7: "شهر رجب",
  8: "شهر شعبان",
  9: "شهر رمضان",
  10: "شوال",
  11: "ذو القعدة",
  12: "ذو الحجة"
});

const IMAM_TAGS = Object.freeze([
  "النبي محمد",
  "فاطمة الزهراء",
  "أمير المؤمنين",
  "الإمام الحسن",
  "الإمام الحسين",
  "الإمام السجاد",
  "الإمام الباقر",
  "الإمام الصادق",
  "الإمام الكاظم",
  "الإمام الرضا",
  "الإمام الجواد",
  "الإمام الهادي",
  "الإمام العسكري",
  "الإمام المهدي",
  "أبو الفضل العباس"
]);

export const IMAM_TAG_SET = new Set(IMAM_TAGS);
const DEATH_TAGS = Object.freeze(["الموت", "الجنازة", "الأموات"]);
export const DEATH_TAG_SET = new Set(DEATH_TAGS);
export const FEVER_TAG = "الحمى";

const SHELF_CANONICAL_TAGS = Object.freeze({
  "الزيارات": ["الزيارة"],
  "الأحراز والعوذات": ["التحصين", "الحفظ", "الأمان"],
  "الصلوات المستحبة": ["الصلاة"],
  "الصلوات على المعصومين": ["الصلاة على المعصومين"],
  "المناجاة": ["التضرع", "الدعاء"],
  "الاستخارة والتفاؤل": [],
  "التعقيبات والأذكار": ["الأذكار"],
  "أعمال ومناسك": ["الأعمال والمناسك"],
  "تعلم": ["الآداب والأحكام"],
  "آداب وأدعية الموت": ["الموت", "الأموات"],
  "خواص السور والآيات": ["القرآن", "خواص السور"],
  "الأدعية المأثورة": ["الدعاء"],
  "أدعية الحوائج والفرج": ["قضاء الحوائج", "الفرج"],
  "أدعية الآلام والأسقام": ["الشفاء", "المرض"]
});

const RECURRENCE_TAGS = Object.freeze({
  annual: "مناسبات سنوية",
  weekly: "أعمال أسبوعية",
  daily: "أعمال يومية",
  monthly: "أعمال شهرية"
});

/**
 * Extract all Hijri months explicitly referenced by execution_window and calendar_rules.
 */
function extractStructuredHijriMonths(item) {
  const months = new Set();
  const ew = item?.execution_window || {};
  if (Number.isInteger(ew.hijri_month)) months.add(ew.hijri_month);
  for (const list of [ew.dates, ew.eve_dates]) {
    if (!Array.isArray(list)) continue;
    for (const d of list) {
      if (Number.isInteger(d?.hijri_month)) months.add(d.hijri_month);
    }
  }
  if (Array.isArray(item?.calendar_rules)) {
    for (const r of item.calendar_rules) {
      if (r?.type === "solar_date") continue;
      if (Number.isInteger(r?.month)) months.add(r.month);
    }
  }
  return [...months].sort((a, b) => a - b);
}

/**
 * Extract explicit (month, day) targets from execution_window and calendar_rules.
 * Excludes broad day ranges (hijri_day_range / start_day..end_day) so e.g. 1-9 Dhul Hijjah
 * does not trigger single-day occasion tags like يوم عرفة.
 */
function extractExactHijriMonthDays(item) {
  const pairs = new Set();
  const addPair = (m, d) => {
    if (Number.isInteger(m) && Number.isInteger(d)) {
      pairs.add(`${m}:${d}`);
    }
  };
  const ew = item?.execution_window || {};
  if (Number.isInteger(ew.hijri_month)) {
    if (Number.isInteger(ew.hijri_day)) addPair(ew.hijri_month, ew.hijri_day);
    if (Array.isArray(ew.hijri_days)) {
      for (const d of ew.hijri_days) addPair(ew.hijri_month, d);
    }
  }
  for (const list of [ew.dates, ew.eve_dates]) {
    if (!Array.isArray(list)) continue;
    for (const d of list) {
      if (!Number.isInteger(d?.hijri_month)) continue;
      if (Number.isInteger(d.hijri_day)) addPair(d.hijri_month, d.hijri_day);
      if (Array.isArray(d.hijri_days)) {
        for (const day of d.hijri_days) addPair(d.hijri_month, day);
      }
    }
  }
  if (Array.isArray(item?.calendar_rules)) {
    for (const r of item.calendar_rules) {
      if (r?.type === "hijri_date" && Number.isInteger(r.month) && Array.isArray(r.days)) {
        for (const day of r.days) addPair(r.month, day);
      }
    }
  }
  return pairs;
}

function ruleHasFriday(r) {
  return (
    (r?.type === "weekday" || r?.type === "hijri_month_weekday") &&
    ((Array.isArray(r.days_of_week) && r.days_of_week.includes(5)) || r.day_of_week === 5 || r.weekday === 5)
  );
}

/**
 * Check whether an entry is a Friday Eve entry strictly from execution_window / calendar_rules.
 */
function isFridayEveEntry(item) {
  const ew = item?.execution_window || {};
  if (Array.isArray(ew.weekdays) && ew.weekdays.includes(5) && (ew.is_eve === true || ew.include_eve === true)) {
    return true;
  }
  if (Array.isArray(ew.windows)) {
    for (const w of ew.windows) {
      if (
        Array.isArray(w?.weekdays) &&
        w.weekdays.includes(5) &&
        (w.is_eve === true || w.include_eve === true || (w.is_eve !== false && (ew.is_eve === true || ew.include_eve === true)))
      ) {
        return true;
      }
    }
  }
  if (Array.isArray(item?.calendar_rules)) {
    for (const r of item.calendar_rules) {
      if (ruleHasFriday(r) && (r.is_eve === true || r.include_eve === true)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Check whether an entry is a Friday daytime entry strictly from execution_window / calendar_rules.
 */
function isFridayDayEntry(item) {
  const ew = item?.execution_window || {};
  if (Array.isArray(ew.weekdays) && ew.weekdays.includes(5) && ew.is_eve !== true) {
    return true;
  }
  if (Array.isArray(ew.windows)) {
    for (const w of ew.windows) {
      if (Array.isArray(w?.weekdays) && w.weekdays.includes(5) && (w.is_eve === false || (w.is_eve !== true && ew.is_eve !== true))) {
        return true;
      }
    }
  }
  if (Array.isArray(item?.calendar_rules)) {
    for (const r of item.calendar_rules) {
      if (ruleHasFriday(r) && r.is_eve !== true) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Derive canonical Hijri month, named occasion, and weekday/eve tags strictly from
 * execution_window and calendar_rules.
 */
export function deriveCalendarTags(item) {
  const canonical = [];
  const addUnique = (tag) => {
    if (tag && !canonical.includes(tag)) canonical.push(tag);
  };
  const months = extractStructuredHijriMonths(item);
  const exactDays = extractExactHijriMonthDays(item);

  for (const m of months) {
    const tag = HIJRI_MONTH_TAGS[m];
    if (tag) addUnique(tag);
  }

  // Named annual occasions strictly from exact (month, day) metadata
  if (exactDays.has("1:10")) addUnique("عاشوراء");
  if (exactDays.has("2:20")) addUnique("الأربعين");
  if (exactDays.has("7:27")) addUnique("يوم المبعث");
  if (exactDays.has("8:15")) addUnique("النصف من شعبان");
  if (exactDays.has("9:19") || exactDays.has("9:21") || exactDays.has("9:23")) {
    addUnique("ليلة القدر");
  }
  if (exactDays.has("10:1")) addUnique("عيد الفطر");
  if (exactDays.has("11:25")) addUnique("دحو الأرض");
  if (exactDays.has("12:9")) addUnique("يوم عرفة");
  if (exactDays.has("12:10")) addUnique("عيد الأضحى");
  if (exactDays.has("12:18")) addUnique("عيد الغدير");
  if (exactDays.has("12:24")) addUnique("يوم المباهلة");

  // Weekday / Eve tags strictly from structured weekday rules
  if (isFridayEveEntry(item)) addUnique("ليلة الجمعة");
  if (isFridayDayEntry(item)) addUnique("يوم الجمعة");

  // Explicit title-based months/occasions/Friday on anytime or reference_note entries (never solar_date)
  const hasSolarRule = Array.isArray(item?.calendar_rules) && item.calendar_rules.some(r => r?.type === "solar_date");
  const isUntimedOrRef = item?.entry_kind === "reference_note" || item?.execution_window?.recurrence === "anytime";
  const titleNorm = normArSearch(item?.title || "");
  if (!hasSolarRule && titleNorm) {
    if (isUntimedOrRef) {
      if (/شهر محرم/.test(titleNorm)) addUnique("شهر محرم");
      if (/شهر صفر/.test(titleNorm)) addUnique("شهر صفر");
      if (/ربيع الاول/.test(titleNorm)) addUnique("ربيع الأول");
      if (/ربيع الاخر/.test(titleNorm)) addUnique("ربيع الآخر");
      if (/جمادي الاولي/.test(titleNorm)) addUnique("جمادى الأولى");
      if (/جمادي الاخره/.test(titleNorm)) addUnique("جمادى الآخرة");
      if (/شهر رجب/.test(titleNorm)) addUnique("شهر رجب");
      if (/شهر شعبان/.test(titleNorm)) addUnique("شهر شعبان");
      if (/شهر رمضان/.test(titleNorm)) addUnique("شهر رمضان");
      if (/شهر شوال/.test(titleNorm)) addUnique("شوال");
      if (/ذ[يو] القعده/.test(titleNorm)) addUnique("ذو القعدة");
      if (/ذ[يو] الحجه/.test(titleNorm)) addUnique("ذو الحجة");
      if (/عاشورا/.test(titleNorm)) addUnique("عاشوراء");
      if (/ليله ويوم الجمعه/.test(titleNorm)) {
        addUnique("ليلة الجمعة");
        addUnique("يوم الجمعة");
      } else {
        if (/ليله الجمعه/.test(titleNorm)) addUnique("ليلة الجمعة");
        if (/يوم الجمعه/.test(titleNorm)) addUnique("يوم الجمعة");
      }
    }
    if (months.includes(12) && /يوم عرفه/.test(titleNorm)) {
      addUnique("يوم عرفة");
    }
  }

  return canonical;
}

// Non-Ma'sum scholar/narrator/idiom phrases to mask before Imam pattern matching
const IMAM_EXCLUSION_PATTERNS = [
  /ابي الحسن الضراب/g,
  /ابو الحسن الضراب/g,
  /الحسين بن (?:ال|لل)امام/g,
  /السيد محمد بن (?:ال|لل)امام/g,
  /ابراهيم بن رسول الله/g,
  /والده (?:ال|لل)امام صاحب الزمان/g,
  /الفجر الصادق/g,
  /(?:السيده )?فاطمه بنت اسد/g,
  /ذ[يو] الحجه/g
];

// Disambiguated full-name patterns ordered from most specific (longest patronymics)
// to least specific. Matches are consumed (masked with spaces) so shorter patterns
// can never re-match patronymic substrings.
const IMAM_PATTERNS = [
  // 0. Multi-Imam / multi-Ma'sum patterns (matched and masked before single-Imam rules)
  {
    tags: ["الإمام الكاظم", "الإمام الجواد"],
    patterns: [
      /(?:ال|لل)امامين الكاظمين/g
    ]
  },
  {
    tags: ["النبي محمد", "فاطمة الزهراء", "الإمام الحسن", "الإمام الحسين"],
    patterns: [
      /بالنبي وفاطمه وابنيها/g
    ]
  },
  {
    tags: ["أمير المؤمنين", "النبي محمد"],
    patterns: [
      /اتحاد النبي وعلي/g
    ]
  },
  {
    tags: ["الإمام الحسن", "الإمام الحسين"],
    patterns: [
      /(?:^|\s)للحسنين(?:\s|$)/g
    ]
  },
  {
    tags: ["النبي محمد", "أمير المؤمنين", "فاطمة الزهراء", "الإمام الحسن", "الإمام الحسين"],
    patterns: [
      /حديث الكسا/g
    ]
  },
  {
    tags: ["الإمام الحسن", "الإمام السجاد", "الإمام الباقر", "الإمام الصادق"],
    patterns: [
      /ايمه البقيع/g
    ]
  },
  // 1. 3-part patronymics & compound full names (most specific first)
  {
    tag: "الإمام العسكري",
    patterns: [
      /الحسن بن علي بن محمد/g,
      /(?:(?:ال|لل)امام )?الحسن العسكري/g,
      /(?:ال|لل)امام العسكري/g,
      /العسكري(?: عليه| عليهما| عليهم)/g
    ]
  },
  {
    tag: "الإمام الجواد",
    patterns: [
      /محمد بن علي بن موسي/g,
      /(?:(?:ال|لل)امام )?محمد التقي الجواد/g,
      /(?:(?:ال|لل)امام )?محمد التقي/g,
      /(?:(?:ال|لل)امام )?محمد الجواد/g,
      /(?:ال|لل)امام الجواد/g
    ]
  },
  {
    tag: "الإمام الرضا",
    patterns: [
      /علي بن موسي الرضا/g,
      /علي بن موسي/g,
      /(?:ال|لل)امام الرضا/g
    ]
  },
  {
    tag: "الإمام الهادي",
    patterns: [
      /علي بن محمد الهادي/g,
      /علي بن محمد النقي/g,
      /علي بن محمد/g,
      /(?:(?:ال|لل)امام )?علي النقي/g,
      /(?:ال|لل)امام الهادي/g
    ]
  },
  {
    tag: "الإمام السجاد",
    patterns: [
      /(?:(?:ال|لل)امام )?علي بن الحسين زين العابدين/g,
      /(?:(?:ال|لل)امام )?علي بن الحسين/g,
      /(?:(?:ال|لل)امام )?زين العابدين/g,
      /(?:ال|لل)امام السجاد/g,
      /الصحيفه السجاديه/g
    ]
  },
  {
    tag: "أبو الفضل العباس",
    patterns: [
      /ابي الفضل العباس بن علي/g,
      /ابو الفضل العباس بن علي/g,
      /العباس بن علي/g,
      /ابي الفضل العباس/g,
      /ابو الفضل العباس/g
    ]
  },
  {
    tag: "الإمام الكاظم",
    patterns: [
      /(?:(?:ال|لل)امام )?موسي بن جعفر الكاظم/g,
      /(?:(?:ال|لل)امام )?موسي بن جعفر/g,
      /(?:(?:ال|لل)امام )?موسي الكاظم/g,
      /(?:ال|لل)امام الكاظم/g
    ]
  },
  {
    tag: "الإمام الصادق",
    patterns: [
      /(?:(?:ال|لل)امام )?جعفر بن محمد الصادق/g,
      /(?:(?:ال|لل)امام )?جعفر بن محمد/g,
      /(?:(?:ال|لل)امام )?جعفر الصادق/g,
      /(?:ال|لل)امام الصادق/g
    ]
  },
  {
    tag: "الإمام الباقر",
    patterns: [
      /(?:(?:ال|لل)امام )?محمد الباقر/g,
      /(?:ال|لل)امام الباقر/g,
      /محمد بن علي/g
    ],
    // Bare "محمد بن علي" inside a title already attributed to الإمام الجواد (e.g. #275) refers to al-Jawad, not al-Baqir
    skipPatternIfMatched: { patternIndex: 2, tag: "الإمام الجواد" }
  },
  {
    tag: "الإمام الحسن",
    patterns: [
      /(?:(?:ال|لل)امام )?الحسن المجتبي/g,
      /الحسن بن علي/g,
      /(?:ال|لل)امام الحسن/g,
      /علي الحسن(?= والحسين)/g
    ]
  },
  {
    tag: "الإمام الحسين",
    patterns: [
      /ابي عبد الله الحسين/g,
      /ابو عبد الله الحسين/g,
      /سيد الشهدا/g,
      /(?:ال|لل)امام الحسين/g,
      /زياره الحسين/g,
      /زياره وارث/g,
      /زياره عاشورا/g,
      /زياره الاربعين/g,
      /يوم عاشورا/g,
      /يوم الاربعين/g,
      /الحسين عليه السلام/g,
      /والحسين عليهما السلام/g
    ]
  },
  {
    tag: "أمير المؤمنين",
    patterns: [
      /(?:(?:ال|لل)امام )?امير المومنين علي بن ابي طالب/g,
      /(?:(?:ال|لل)امام )?امير المومنين علي/g,
      /علي بن ابي طالب/g,
      /(?:(?:ال|لل)امام )?(?:ب|ل)?امير المومنين/g,
      /(?:ال|لل)امام علي(?: عليه| عليهما| عليهم|$|\s)/g,
      /عيد الغدير/g
    ]
  },
  {
    tag: "الإمام المهدي",
    patterns: [
      /(?:(?:ال|لل)امام )?صاحب الزمان/g,
      /(?:(?:ال|لل)امام )?صاحب الامر/g,
      /(?:(?:ال|لل)امام )?ولي العصر/g,
      /(?:ب|ل)?امام الزمان/g,
      /(?:ب|ل)?امام العصر/g,
      /(?:ال|لل)امام الحجه/g,
      /(?:ال|لل)امام المهدي/g,
      /الناحيه المقدسه/g,
      /(?:(?:ال|لل)امام )?المنتظر/g,
      /ولي الامر المنتظر/g,
      /زياره ال يس/g,
      /دعا الندبه/g,
      /دعا عظم البلا/g,
      /دعا عهد(?! الميت)(?=$|[\s،.:؛()«»\-/])/g,
      /مولانا القايم/g,
      /دعا في زمن الغيبه/g,
      /النواب الاربعه/g
    ]
  },
  {
    tag: "فاطمة الزهراء",
    patterns: [
      /(?:(?:السيده |للسيده |بالسيده ))?فاطمه الزهرا/g,
      /(?:السيده |للسيده |بالسيده )فاطمه/g,
      /(?:السيده |للسيده |بالسيده )الزهرا/g,
      /فاطمه عليها السلام/g,
      /تسبيح الزهرا/g,
      /الزهرا/g
    ]
  },
  {
    tag: "النبي محمد",
    patterns: [
      /خاتم الانبيا/g,
      /رسول الله/g,
      /(?:ال|لل)نبي الاكرم/g,
      /(?:ال|لل)نبي محمد/g,
      /(?:ال|لل)نبي صلي الله/g,
      /ولاده النبي/g,
      /في مدح النبي/g,
      /زياره النبي/g,
      /(?:ليله|يوم) المبعث/g,
      /(?:^|\s)بالنبي(?:\s|$)/g
    ]
  }
];

/**
 * Derive Imam / Ma'sum tags strictly from `title` and `about` using disambiguated
 * full-name patterns ordered from most specific to least specific.
 * Excludes `citations`, `book`, and `main`.
 */
export function deriveImamTags(item) {
  const titleNorm = normArSearch(item?.title || "");
  const isCompositeOccasionTitle =
    getCanonicalShelf(item) === "أعمال ومناسك" &&
    /^اعمال\s+(?:يوم|ليله)(?:\s|$)/.test(titleNorm);
  let working = isCompositeOccasionTitle
    ? titleNorm
    : normArSearch(`${item?.title || ""} ${item?.about || ""}`);
  if (!working) return [];

  for (const excl of IMAM_EXCLUSION_PATTERNS) {
    working = working.replace(excl, " ");
  }

  const matched = [];
  const matchedSet = new Set();

  for (const spec of IMAM_PATTERNS) {
    let hit = false;
    for (let i = 0; i < spec.patterns.length; i++) {
      if (
        spec.skipPatternIfMatched &&
        spec.skipPatternIfMatched.patternIndex === i &&
        matchedSet.has(spec.skipPatternIfMatched.tag)
      ) {
        continue;
      }
      const re = spec.patterns[i];
      re.lastIndex = 0;
      if (re.test(working)) {
        hit = true;
        re.lastIndex = 0;
        working = working.replace(re, " ");
      }
    }
    if (hit) {
      const specTags = Array.isArray(spec.tags) ? spec.tags : [spec.tag];
      for (const tag of specTags) {
        if (tag && !matchedSet.has(tag)) {
          matchedSet.add(tag);
          matched.push(tag);
        }
      }
    }
  }

  if (normArSearch(item?.main || "") === "المناجاه الخمس عشره" && !matchedSet.has("الإمام السجاد")) {
    matchedSet.add("الإمام السجاد");
    matched.push("الإمام السجاد");
  }
  if (item?.id === 67 && !matchedSet.has("فاطمة الزهراء")) {
    matchedSet.add("فاطمة الزهراء");
    matched.push("فاطمة الزهراء");
  }

  return matched;
}

/**
 * Check whether an entry legitimately belongs to the death/funeral/deceased topic
 * strictly from `category`, `title`, and `about` (never `book`, `main`, or `citations`).
 */
export function isDeathTopicEntry(item) {
  const cat = getCanonicalShelf(item);
  if (cat === "آداب وأدعية الموت") return true;
  const text = normArSearch(`${item?.title || ""} ${item?.about || ""}`);
  // Word-safe Arabic boundaries so "اموت" (#560) and "دفع الوحشه" (#600) never match
  return /(?:^|\s)[وبلكف]?(?:الموت|موت|الميت|للميت|ميت|الموتي|الاموات|للاموات|جنازه|الجنازه|احتضار|المحتضر|محتضر|التلقين|تلقين|التشييع|تشييع|ليله الدفن|دفن الميت|تغسيل|تكفين|زياره قبور المومنين|اهل القبور)(?:\s|$)/.test(text);
}

/**
 * Check whether an entry legitimately belongs to the fever topic (`الحمى`)
 * strictly from `category`, `title`, and `about` (never `book`, `main`, or `citations`).
 */
export function isFeverTopicEntry(item) {
  if (item?.id === 67) return true;
  const text = normArSearch(`${item?.category || ""} ${item?.title || ""} ${item?.about || ""}`);
  return /(?:^|\s)[وبلكف]?(?:الحمي|حمي)(?:\s|$)/.test(text);
}

function hasArWord(text, alternation) {
  if (!text || !alternation) return false;
  const parts = alternation
    .split("|")
    .map(part => normArSearch(part))
    .filter(Boolean)
    .map(part => {
      if (part.startsWith("ال") && part.length > 2 && !part.includes(" ")) {
        return `(?:(?:[وبلكف])?ال|لل)${part.slice(2)}`;
      }
      if (part.length < 3) {
        return part;
      }
      return part.includes(" ") ? `(?:لل|[وبلكف])?${part}` : `(?:(?:[وبلكف])?(?:ال)?|لل)${part}`;
    });
  if (!parts.length) return false;
  return new RegExp(`(?:^|\\s)(?:${parts.join("|")})(?:\\s|$)`).test(text);
}

const PROTECTION_AND_NEEDS_RULES = Object.freeze([
  { field: "metaText", words: "حسد|الحسد|حاسد|الحاسد|حسود|الحسود|معوذتين|المعوذتين|الفلق", tags: ["الحسد", "التحصين", "الحفظ"] },
  { field: "evilEyeText", words: "العين|عين الحاسد", tags: ["العين", "التحصين", "الحفظ"] },
  { cat: "الأحراز والعوذات", words: "حرز|الحرز|عوذه|العوذه|تعويذ|التعويذ|تعويذه|التعويذه|حجاب|تحصين|التحصين|حفظ|الحفظ|امان|الامان|الشياطين|اللصوص|العقرب|وسوسه|الخوف|ابليس|الشيطان", re: /دفع البلا/, tags: ["التحصين", "الحفظ", "الأمان"] },
  { words: "بليات|بليه|مصيبه|افات|مبتلي|المبتلي", re: /دفع البلا|عظم البلا|والبلا/, tags: ["دفع البلاء"] },
  { field: "topicalText", words: "الدين|الديون", re: /قضا الدين|ادا الدين/, tags: ["قضاء الدين", "الفرج"] },
  { field: "topicalText", words: "رزق|الرزق|المعيشه|الفقر|الغني|بركه|البركه", re: /زياده\s+(?:العلم\s+و)?المال/, tags: ["الرزق"] },
  { field: "distressText", words: "هم|الهم|غم|الغم|كرب|الكرب|كربه|الكربه|حزن|الحزن|ضيق|الضيق|شدايد|الشدايد|شده|الشده|عسره|العسره|ظلم|الظلم|بلاء|البلاء|فرج|الفرج|مهموم|المهموم|مبتلي|المبتلي", tags: ["الهم والغم", "الفرج"] },
  { field: "topicalText", cat: "أدعية الحوائج والفرج", words: "حوايج|الحوايج|حاجه|الحاجه|مهمات|المهمات|تيسير|الاستجابه", tags: ["قضاء الحوائج", "الفرج"] }
]);

const FAMILY_AND_INTENT_RULES = Object.freeze([
  { words: "الوالدين|لوالديه|والديه|الابوين", tags: ["الوالدين"] },
  { words: "استخاره|الاستخاره", tags: ["الاستخارة"] },
  { words: "تفاول|التفاول", tags: ["التفاؤل"] },
  { words: "الفهم|الذهن|الحافظه|النسيان|مطالعه|المطالعه", re: /لزياده العلم/, tags: ["الفهم"] },
  { words: "الزفاف|الزواج|زواج|التزويج", tags: ["الزواج"] },
  { words: "الولاده|ولدها|ذريه|الذريه|العقيقه|الختان|ختان", tags: ["الذرية"] }
]);

const TAQIBAT_QURAN_MOSQUE_RULES = Object.freeze([
  { type: "تعقيبات", words: "تعقيب|التعقيب|تعقيبات|التعقيبات", re: /بعد كل صلاه|بعد الفريضه|عقب الصلوات/, tags: ["التعقيبات", "الأذكار"] },
  { cat: "خواص السور والآيات", words: "سوره|السوره|سور|السور|ايه|ايات|الايات|القران|تلاوه|ختم", tags: ["القرآن"] },
  { field: "topicalText", re: /مسجد الكوفه/, rawMainIncludes: "مسجد الكوفة", tags: ["مسجد الكوفة"] },
  { re: /مسجد السهله/, tags: ["مسجد السهلة"] }
]);

function applyTopicalRules(tags, rules, { texts, cat, item, rawMain }) {
  for (const r of rules) {
    const txt = texts[r.field || "titleAbout"];
    if (
      (r.cat && cat === r.cat) ||
      (r.type && item?.type === r.type) ||
      (r.words && hasArWord(txt, r.words)) ||
      (r.re && r.re.test(txt)) ||
      (r.rawMainIncludes && rawMain.includes(r.rawMainIncludes))
    ) {
      tags.push(...r.tags);
    }
  }
}

/**
 * Derive secondary topical tags from structured fields (`category`, `title`, `about`,
 * `home_section`, `requires_wudu`, `execution_window`, and safe non-composite `main`).
 * Sensitive topics (`الموت`, `الجنازة`, `الأموات`, `الحمى`) are strictly scoped to
 * `category`, `title`, and `about`.
 */
function deriveSecondaryTopicalTags(item, imamTags = deriveImamTags(item)) {
  const tags = [];
  const cat = getCanonicalShelf(item);
  // Exclude broad/composite main titles that cause topic bleed
  const rawMain = typeof item?.main === "string" ? item.main.trim() : "";
  const isCompositeMain = isCompositeBleedMain(rawMain);
  const rawAbout = typeof item?.about === "string" ? item.about.trim() : "";
  const cleanedAbout = isCompositeMain && rawMain && rawAbout.includes(rawMain)
    ? rawAbout.split(rawMain).join("").trim()
    : rawAbout;
  const colonIdx = cleanedAbout.indexOf(":");
  const strippedAbout = colonIdx !== -1 ? cleanedAbout.slice(colonIdx + 1).trim() : cleanedAbout;
  const titleAbout = normArSearch(`${item?.title || ""} ${strippedAbout}`);
  const ew = item?.execution_window || {};
  const months = extractStructuredHijriMonths(item);

  const safeMain = isCompositeMain ? "" : normArSearch(rawMain);
  const topicalText = safeMain ? `${titleAbout} ${safeMain}` : titleAbout;

  // Sensitive topic: Death / Funeral / Deceased (strictly category + title + about)
  if (isDeathTopicEntry(item)) {
    if (cat === "آداب وأدعية الموت" || hasArWord(titleAbout, "الموت|موت|احتضار|محتضر|المحتضر|ليله الدفن")) tags.push("الموت");
    if (hasArWord(titleAbout, "جنازه|الجنازه|تشييع|التشييع|تلقين|التلقين|تلقينه|الدفن|دفن|تكفين|التكفين|كفن|الكفن|تغسيل|التغسيل|حنوط|الحنوط") || /غسل الميت/.test(titleAbout)) tags.push("الجنازة");
    if (cat === "آداب وأدعية الموت" || hasArWord(titleAbout, "اموات|الاموات|للاموات|موتي|الموتي|ميت|الميت|للميت|قبور المومنين|اهل القبور|ليله الدفن")) tags.push("الأموات");
  }

  // Sensitive topic: Fever (strictly category + title + about)
  if (isFeverTopicEntry(item)) tags.push(FEVER_TAG);

  // Healing / Illness / Wellbeing
  if (
    cat === "أدعية الآلام والأسقام" ||
    hasArWord(
      titleAbout,
      "شفاء|الشفاء|مرض|المرض|مريض|المريض|امراض|الامراض|علل|العلل|سقم|السقم|اسقام|الاسقام|داء|الم|الالم|الام|الالام|صداع|الصداع|وجع|الوجع|سعال|السعال|حمي|الحمي|برص|البرص|قولنج|القولنج|زحير|الزحير|عافيه|العافيه|الاسنان|الشقيقه|البطن|البصر|العشي|الصدر|اورام|الثاليل|الجرب|الولاده"
    )
  ) {
    tags.push("الشفاء", "المرض");
  } else if (/التربه المقدسه/.test(titleAbout)) {
    tags.push("الشفاء");
  }

  // Protection / Amulets / Magic (Sorcery) / Envy / Evil Eye / Sustenance / Debt / Relief / Needs
  const fullText = normArSearch(`${item?.title || ""} ${strippedAbout} ${item?.fadila || ""} ${item?.arabic_text || ""}`);
  const metaText = normArSearch(`${item?.title || ""} ${strippedAbout} ${item?.fadila || ""}`);
  const isSorceryEntry = /(?:ابطال|دفع|شر)\s+السحر|والحسد\s+والسحر|سحر\s+كل\s+ساحر|الشياطين\s+والسحره/.test(metaText);
  if (isSorceryEntry) tags.push("إبطال السحر", "التحصين", "الحفظ");
  const ruleCtx = {
    texts: {
      titleAbout,
      topicalText,
      metaText,
      evilEyeText: titleAbout.replace(/(?:^|[\s،.:؛()«»\-/])[وبلكف]?الم العين(?=$|[\s،.:؛()«»\-/])/g, " "),
      distressText: topicalText.replace(/ر[ؤو]يه اهل البلا|كلمات الفرج/g, " ")
    },
    cat,
    item,
    rawMain
  };
  applyTopicalRules(tags, PROTECTION_AND_NEEDS_RULES, ruleCtx);

  // Night prayer / Tahajjud / Pre-dawn Suhur (disjoint from sorcery and Ramadan Sahar)
  const isRamadanSahar = !isSorceryEntry && (
    (months.includes(9) && hasArWord(titleAbout, "سحر|السحر|اسحار|الاسحار")) ||
    /اسحار شهر رمضان|السحر.*رمضان/.test(topicalText)
  );
  const isNightPrayer = !isSorceryEntry && (
    hasArWord(titleAbout, "صلاه الليل|نافله الليل") ||
    hasArWord(titleAbout, "التهجد|تهجد|وتر|الوتر|الشفع")
  );
  if (isRamadanSahar) tags.push("أسحار رمضان", "وقت السحر");
  if (isNightPrayer) tags.push("صلاة الليل", "وقت السحر");

  // Travel (exclude historical/narrative reference notes such as #290)
  const isNarrativeTravelNote = cat === "تعلم" && item?.type === "سور وآيات ومرويات ومقدمات";
  if (!isNarrativeTravelNote && (hasArWord(topicalText, "سفر|السفر|مسافر|المسافر|ركوب") || /الخروج من المنزل/.test(topicalText))) {
    tags.push("السفر", "الحفظ");
  }

  // Sleep / Bedtime (single canonical tag per concept; exclude waking-up duas)
  const isWakingUpEntry = item?.home_section !== "bedtime" && hasArWord(titleAbout, "استيقاظ|الاستيقاظ");
  if (!isWakingUpEntry && (item?.home_section === "bedtime" || hasArWord(titleAbout, "النوم|المنام|الارق"))) {
    tags.push("قبل النوم");
  }

  // Family, Study & Life Intent Topics
  applyTopicalRules(tags, FAMILY_AND_INTENT_RULES, ruleCtx);

  // Morning & Evening
  const ewLabelNorm = normArSearch(ew?.label_ar || "");
  const ewTriggers = Array.isArray(ew?.prayer_triggers) ? ew.prayer_triggers : [];
  const hasFajrToSunriseSpan = ew?.start_anchor === "fajr" && ew?.end_anchor === "sunrise" && ewTriggers.length === 0;
  const hasFajrOrFajrMaghribTriggers = ewTriggers.length > 0 && ewTriggers.includes("fajr") && ewTriggers.every(p => p === "fajr" || p === "maghrib");
  if (
    /الصباح والمسا|صلاه الصبح|بعد الفجر|بعد المغرب|طلوع الشمس|طلوع الفجر|غروب الشمس|بين الطلوعين/.test(topicalText) ||
    hasArWord(topicalText, "الصباح|المساء") ||
    /الصباح والمسا|بعد صلاه الصبح|بعد صلاه الفجر|بين الطلوعين/.test(ewLabelNorm) ||
    hasFajrToSunriseSpan ||
    hasFajrOrFajrMaghribTriggers
  ) {
    tags.push("الصباح والمساء");
  }

  // Fasting, Forgiveness & Prostration of gratitude
  if (isRamadanSahar || hasArWord(titleAbout, "صيام|الصيام|صوم|الصوم|افطار|الافطار|سحور|السحور|صايم") || /فضيله شهر رمضان/.test(titleAbout)) tags.push("الصيام");
  if (hasArWord(titleAbout, "استغفار|الاستغفار|استغفر|توبه|التوبه|ذنب|ذنوب|الذنوب|ذنوبي|مغفره|المغفره|عفو|عفوك|التايبين|المذنبين")) tags.push("الاستغفار");
  if (/سجده الشكر|سجود الشكر/.test(titleAbout) || /سجدة الشكر|سجود الشكر/.test(item?.execution_window?.label_ar || "")) tags.push("سجدة الشكر");

  // Salawat on the Prophet (explicit Prophet salawat only; not Imam salawat)
  const openingText = normArSearch((item?.arabic_text || "").slice(0, 400));
  const isProphetSalawatInCat =
    cat === "الصلوات على المعصومين" &&
    !/^صلوات علي (?!النبي)/.test(normArSearch(item?.title || "")) &&
    /(?:اللهم صل علي محمد(?! بن علي)|ان تصلي علي محمد(?! بن علي)|يصلون علي النبي)/.test(openingText);
  if (/(?:فضيله صلوات|(?:ال)?صل(?:اه|وات) علي النبي)/.test(titleAbout) || isProphetSalawatInCat) tags.push("الصلاة على النبي");

  // Tasbih / Dhikr / Taqibat / Quran / Mosques (exclude Istikhara shelf such as bead Istikhara #479)
  if (
    cat !== "الاستخارة والتفاؤل" &&
    (
      item?.type === "تسبيحات وتهليلات واستغفار" ||
      hasArWord(titleAbout, "تسبيح|التسبيح|تسبيحات|التسبيحات|تهليل|تهليلات|حوقله|اذكار|الاذكار") ||
      (cat === "التعقيبات والأذكار" && hasArWord(titleAbout, "ذكر|الذكر")) ||
      /بذكر الحوقله|ذكر الله/.test(titleAbout)
    )
  ) {
    tags.push("التسبيح", "الأذكار");
  }
  applyTopicalRules(tags, TAQIBAT_QURAN_MOSQUE_RULES, ruleCtx);

  // Shrine Cities (strictly scoped to Ziyarah shelf)
  const titleNorm = normArSearch(item?.title || "");
  if (cat !== "الزيارات" && hasArWord(titleNorm, "زياره|الزياره")) tags.push("الزيارة");
  if (cat === "الزيارات") {
    const imamSet = new Set(Array.isArray(imamTags) ? imamTags : []);
    const hasAnyImam = (...names) => names.some(n => imamSet.has(n));
    const shrineRules = [
      [hasAnyImam("الإمام الحسين", "أبو الفضل العباس") && !/عند قبر امير المومنين/.test(titleAbout), ["كربلاء"]],
      [imamSet.has("أمير المؤمنين"), ["النجف"]],
      [hasAnyImam("الإمام الكاظم", "الإمام الجواد"), ["الكاظمية"]],
      [imamSet.has("الإمام الرضا"), ["مشهد"]],
      [/السيده المعصومه|فاطمه المعصومه/.test(titleAbout), ["فاطمة المعصومة", "قم"]],
      [hasAnyImam("الإمام الهادي", "الإمام العسكري") || /سامرا|سرداب|السرداب/.test(topicalText), ["سامراء"]],
      [hasAnyImam("الإمام الحسن", "الإمام السجاد", "الإمام الباقر", "الإمام الصادق") || /البقيع|ابراهيم بن رسول الله|فاطمه بنت اسد/.test(titleAbout), ["البقيع", "المدينة المنورة"]],
      [imamSet.has("فاطمة الزهراء") || (imamSet.has("النبي محمد") && !/ولاده النبي|الزياره الجامعه|المبعث/.test(titleAbout)) || /السيد حمزه|شهدا احد/.test(titleAbout), ["المدينة المنورة"]]
    ];
    for (const [cond, shrineTags] of shrineRules) {
      if (cond) tags.push(...shrineTags);
    }
  } else if (/المدينه المنوره/.test(titleNorm)) {
    tags.push("المدينة المنورة");
  }

  // Prayer / Topical Wudu & Purity (strictly topical — never from requires_wudu prerequisite)
  const prayerTitleAbout = normArSearch(
    `${item?.title || ""} ${strippedAbout.replace(/مأخوذ\s+من\s+[^،.\n]+/g, " ")}`
  ).replace(
    /(?:بعد\s+(?:كل\s+|الفراغ\s+من\s+)?(?:ال)?صلاه|قبل\s+الصلاه|عقب\s+الصلوات|تعقيب\s+(?:ال)?صلاه|المختصه\s+بصلاه|عند\s+(?:القيام\s+للصلاه|صلاه)|للاستيقاظ\s+لصلاه\s+الليل|في\s+سجده\s+صلاه\s+الليل|فضيله\s+صلوات)/g,
    " "
  );
  if (
    cat !== "الصلوات على المعصومين" &&
    (
      cat === "الصلوات المستحبة" ||
      hasArWord(prayerTitleAbout, "صلاه|الصلاه|صلوات|الصلوات|ركعه|ركعات|نافله|النوافل") ||
      (cat === "أعمال ومناسك" && hasArWord(prayerTitleAbout, "يوم") && /صلاه العيد/.test(fullText))
    )
  ) {
    tags.push("الصلاة");
  }
  if (hasArWord(titleAbout, "وضوء|الوضوء")) tags.push("الوضوء");

  // Ethics / Etiquette (exclude illness/death shelves and ritual-procedure entries)
  if (
    cat !== "أدعية الآلام والأسقام" &&
    cat !== "آداب وأدعية الموت" &&
    !/بيت الخلا|الختان/.test(titleAbout) &&
    hasArWord(titleAbout, "اداب|الاداب|اخلاق|الاخلاق|مكارم")
  ) {
    tags.push("الأخلاق والآداب");
  }

  // Recurrence cadence tag as secondary fallback after canonical tags
  const recTag = RECURRENCE_TAGS[ew.recurrence];
  if (recTag) tags.push(recTag);

  return tags;
}

/**
 * Compute deterministic, priority-ordered, deduplicated Arabic tags (max 10) for an entry.
 * Priority order before 10-tag cap:
 *   1. Canonical Hijri month, named occasion, and weekday/eve tags (from execution_window & calendar_rules)
 *   2. Canonical Imam / Ma'sum attribution tags (from title & about only)
 *   3. Canonical shelf category tags (from category)
 *   4. Secondary topical tags (with strict scoping for sensitive topics)
 */
function buildTagsForItem(item) {
  const calendarTags = deriveCalendarTags(item);
  const imamTags = deriveImamTags(item);
  const shelf = getCanonicalShelf(item);
  const shelfNorm = normArSearch(shelf);
  const shelfTags = SHELF_CANONICAL_TAGS[shelf] || ["الدعاء"];
  const secondaryTags = deriveSecondaryTopicalTags(item, imamTags);

  const ordered = [
    ...calendarTags,
    ...imamTags,
    ...shelfTags,
    ...secondaryTags
  ];

  const result = [];
  const seen = new Set();
  for (const rawTag of ordered) {
    if (typeof rawTag !== "string") continue;
    const tag = rawTag.trim();
    if (!tag) continue;
    const norm = normArSearch(tag);
    if (!norm || norm === shelfNorm || seen.has(norm)) continue;
    seen.add(norm);
    result.push(tag);
    if (result.length >= MAX_TAGS) break;
  }

  return result;
}

function runTagBuild() {
  const full = readJson("data/mafatih_full.json");
  let changed = 0;
  for (const item of full) {
    const nextTags = buildTagsForItem(item);
    if (JSON.stringify(item.tags) !== JSON.stringify(nextTags)) {
      item.tags = nextTags;
      changed++;
    }
  }
  if (changed > 0) {
    writeFileSync(repoPath("data/mafatih_full.json"), JSON.stringify(full), "utf8");
  }
  return { total: full.length, changed };
}

if (isDirectExecution(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes("--timed-deeds")) {
    const homeIndex = readJson("data/mafatih_home_index.json");
    const timedDeeds = buildTimedDeedsManifest(homeIndex);
    writeFileSync(repoPath("worker/timed-deeds-manifest.json"), JSON.stringify(timedDeeds), "utf8");
    console.log(`[TIMED-DEEDS OK] ${timedDeeds.length} timed deeds -> worker/timed-deeds-manifest.json`);
  } else if (args.includes("--tags")) {
    const { total, changed } = runTagBuild();
    console.log(`[TAGS OK] ${total} records processed (${changed} updated) -> data/mafatih_full.json`);
  } else if (args.includes("--sync-citations")) {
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
      `${summary.derivedAnnualLabels} annual label_ar updated`
    );
  }
}
