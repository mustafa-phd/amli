import { mkdirSync, writeFileSync } from "node:fs";
import { isDirectExecution, readJson, repoPath, sha256Prefix32, walkFiles } from "./lib/load-data.mjs";
import { REQUIRED_DETAIL_CHUNK_FILES, REQUIRED_MANIFEST_FILES } from "./check-manifest.mjs";

const ARABIC_DIGITS = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];

export const HIJRI_MONTHS_GENITIVE = {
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

export const SOLAR_MONTHS_AR = {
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

export const WEEKDAYS_INDEFINITE_AR = {
  0: "أحد",
  1: "اثنين",
  2: "ثلاثاء",
  3: "أربعاء",
  4: "خميس",
  5: "جمعة",
  6: "سبت"
};

const INDEX_FIELDS = [
  "id",
  "title",
  "type",
  "temporal",
  "subtemporal",
  "book",
  "main",
  "about",
  "calendar_rules",
  "execution_window",
  "schedule_mode",
  "schedule_anchor",
  "hero_eligible",
  "verification_status",
  "entry_kind",
  "content_status",
  "requires_wudu"
];

export function toArabicDigits(value) {
  return String(value).replace(/\d/g, d => ARABIC_DIGITS[Number(d)]);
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
    return existingLabel === "سنوي • ليلة ويوم المبعث النبوي (٢٧ رجب)";
  }
  if (ew.is_eve === true && ew.hijri_month === 9 && ew.hijri_day === 23) {
    return existingLabel === "سنوي • ليلة ٢٣ من شهر رمضان المبارك (ليلة القدر)";
  }
  return false;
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

  const isEve = ew.is_eve === true;
  const incEve = ew.include_eve === true;

  // Solar calendar entries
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

/**
 * Replaces closed embedded `(سنوي • ...)` timing label spans in guide text with
 * the canonical `labelAr`, leaving all other text unchanged.
 */
export function syncEmbeddedAnnualTimingLabels(text, labelAr) {
  if (typeof text !== "string" || typeof labelAr !== "string" || !labelAr) {
    return text;
  }
  const spans = extractEmbeddedAnnualTimingSpans(text).filter(s => !s.unclosed);
  if (spans.length === 0) return text;
  let out = "";
  let cursor = 0;
  for (const span of spans) {
    out += text.slice(cursor, span.start);
    out += `(${labelAr})`;
    cursor = span.end;
  }
  out += text.slice(cursor);
  return out;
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
  }
  return out;
}

function addToBucket(map, key, id, isEve, includeEve) {
  if (!map[key]) map[key] = { eve_after_sunset: [], daytime: [] };
  const target = map[key];
  if (isEve) {
    if (!target.eve_after_sunset.includes(id)) target.eve_after_sunset.push(id);
  } else if (includeEve) {
    if (!target.eve_after_sunset.includes(id)) target.eve_after_sunset.push(id);
    if (!target.daytime.includes(id)) target.daytime.push(id);
  } else {
    if (!target.daytime.includes(id)) target.daytime.push(id);
  }
}

function compareCompositeKeys(a, b) {
  const pa = a.split("-").map(Number);
  const pb = b.split("-").map(Number);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? -1;
    const vb = pb[i] ?? -1;
    if (va !== vb) return va - vb;
  }
  return a.localeCompare(b);
}

function sortBucketMap(map) {
  const sorted = {};
  for (const key of Object.keys(map).sort(compareCompositeKeys)) {
    sorted[key] = {
      eve_after_sunset: [...map[key].eve_after_sunset].sort((a, b) => a - b),
      daytime: [...map[key].daytime].sort((a, b) => a - b)
    };
  }
  return sorted;
}

export function buildDerivedArtifacts(fullItems) {
  const timingWindows = {};
  const mafatihIndex = [];
  const calendarSchedule = {};
  const rawBuckets = {
    hijri: {},
    hijri_month: {},
    hijri_last_day: {},
    monthly_day: {},
    monthly_last_day: { eve_after_sunset: [], daytime: [] },
    weekday: {},
    hijri_month_weekday: {},
    hijri_month_weekday_occ: {},
    solar_date: {},
    solar_month: {}
  };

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
      if (item.guide && typeof item.guide.performance === "string") {
        const nextPerformance = syncEmbeddedAnnualTimingLabels(item.guide.performance, ew.label_ar);
        if (nextPerformance !== item.guide.performance) {
          item.guide.performance = nextPerformance;
          syncedGuideTimingLabels++;
        }
      }
    }

    if (Array.isArray(item.calendar_rules)) {
      item.calendar_rules = item.calendar_rules.map(rule => syncRuleEveFlags(rule, ew));
      calendarSchedule[idStr] = item.calendar_rules;
    }

    timingWindows[idStr] = ew;

    const idxRecord = {};
    for (const field of INDEX_FIELDS) {
      if (item[field] !== undefined) {
        idxRecord[field] = item[field];
      }
    }
    mafatihIndex.push(idxRecord);

    // Explicit exclusion: structural_note entries (such as ID 197) are excluded from hijri_day_buckets.json
    if (item.entry_kind === "structural_note" || !Array.isArray(item.calendar_rules)) {
      continue;
    }

    for (const r of item.calendar_rules) {
      const isEve = r.is_eve === true;
      const incEve = r.include_eve === true;

      if (r.type === "hijri_date") {
        let days = [];
        if (Array.isArray(r.days) && r.days.length > 0) {
          days = r.days;
        } else if (Number.isInteger(r.start_day) && Number.isInteger(r.end_day)) {
          for (let d = r.start_day; d <= r.end_day; d++) days.push(d);
        }
        for (const d of days) {
          addToBucket(rawBuckets.hijri, `${r.month}-${d}`, id, isEve, incEve);
        }
      } else if (r.type === "hijri_month") {
        addToBucket(rawBuckets.hijri_month, String(r.month), id, isEve, incEve);
      } else if (r.type === "hijri_last_day") {
        addToBucket(rawBuckets.hijri_last_day, String(r.month), id, isEve, incEve);
      } else if (r.type === "hijri_monthly") {
        if (Array.isArray(r.days)) {
          for (const d of r.days) {
            addToBucket(rawBuckets.monthly_day, String(d), id, isEve, incEve);
          }
        }
        if (r.last_day === true) {
          if (isEve) {
            if (!rawBuckets.monthly_last_day.eve_after_sunset.includes(id)) {
              rawBuckets.monthly_last_day.eve_after_sunset.push(id);
            }
          } else if (incEve) {
            if (!rawBuckets.monthly_last_day.eve_after_sunset.includes(id)) {
              rawBuckets.monthly_last_day.eve_after_sunset.push(id);
            }
            if (!rawBuckets.monthly_last_day.daytime.includes(id)) {
              rawBuckets.monthly_last_day.daytime.push(id);
            }
          } else {
            if (!rawBuckets.monthly_last_day.daytime.includes(id)) {
              rawBuckets.monthly_last_day.daytime.push(id);
            }
          }
        }
      } else if (r.type === "weekday") {
        for (const dow of r.days_of_week || []) {
          addToBucket(rawBuckets.weekday, String(dow), id, isEve, incEve);
        }
      } else if (r.type === "hijri_month_weekday") {
        if (r.occurrence != null) {
          addToBucket(rawBuckets.hijri_month_weekday_occ, `${r.month}-${r.day_of_week}-${r.occurrence}`, id, isEve, incEve);
        } else {
          addToBucket(rawBuckets.hijri_month_weekday, `${r.month}-${r.day_of_week}`, id, isEve, incEve);
        }
      } else if (r.type === "solar_date") {
        if (r.day != null) {
          addToBucket(rawBuckets.solar_date, `${r.month}-${r.day}`, id, isEve, incEve);
        } else {
          addToBucket(rawBuckets.solar_month, String(r.month), id, isEve, incEve);
        }
      }
    }
  }

  const hijriDayBuckets = {
    version: 1,
    hijri: sortBucketMap(rawBuckets.hijri),
    hijri_month: sortBucketMap(rawBuckets.hijri_month),
    hijri_last_day: sortBucketMap(rawBuckets.hijri_last_day),
    monthly_day: sortBucketMap(rawBuckets.monthly_day),
    monthly_last_day: {
      eve_after_sunset: [...rawBuckets.monthly_last_day.eve_after_sunset].sort((a, b) => a - b),
      daytime: [...rawBuckets.monthly_last_day.daytime].sort((a, b) => a - b)
    },
    weekday: sortBucketMap(rawBuckets.weekday),
    hijri_month_weekday: sortBucketMap(rawBuckets.hijri_month_weekday),
    hijri_month_weekday_occ: sortBucketMap(rawBuckets.hijri_month_weekday_occ),
    solar_date: sortBucketMap(rawBuckets.solar_date),
    solar_month: sortBucketMap(rawBuckets.solar_month)
  };

  return {
    fullItems,
    timingWindows,
    mafatihIndex,
    calendarSchedule,
    hijriDayBuckets,
    derivedAnnualLabels,
    syncedGuideTimingLabels
  };
}

const CHUNK_SIZE = 50;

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
    const detail = {
      arabic_text: item.arabic_text ?? ""
    };
    if (item.guide !== undefined) detail.guide = item.guide;
    if (item.fadila !== undefined) detail.fadila = item.fadila;
    if (item.after_ziyarah !== undefined) detail.after_ziyarah = item.after_ziyarah;
    detail.book = item.book ?? "";
    detail.part = item.part ?? "";
    detail.citations = item.citations ?? [];
    if (item.primary_source_note !== undefined) {
      detail.primary_source_note = item.primary_source_note;
    }
    chunkMap.get(chunkNum)[String(item.id)] = detail;
  }
  return chunkMap;
}

export function runBuild() {
  const full = readJson("data/mafatih_full.json");
  const manifest = readJson("data/catalog_manifest.json");

  const {
    fullItems,
    timingWindows,
    mafatihIndex,
    calendarSchedule,
    hijriDayBuckets,
    derivedAnnualLabels,
    syncedGuideTimingLabels
  } = buildDerivedArtifacts(full);

  const detailChunks = buildDetailChunks(fullItems);

  writeFileSync(repoPath("data/mafatih_full.json"), JSON.stringify(fullItems, null, 2) + "\n", "utf8");
  writeFileSync(repoPath("data/timing_windows.json"), JSON.stringify(timingWindows, null, 2) + "\n", "utf8");
  writeFileSync(repoPath("data/mafatih_index.json"), JSON.stringify(mafatihIndex), "utf8");
  writeFileSync(repoPath("data/calendar_schedule.json"), JSON.stringify(calendarSchedule, null, 2) + "\n", "utf8");
  writeFileSync(repoPath("data/hijri_day_buckets.json"), JSON.stringify(hijriDayBuckets), "utf8");

  mkdirSync(repoPath("data/details"), { recursive: true });
  const chunkNums = Array.from(detailChunks.keys()).sort((a, b) => a - b);
  for (const chunkNum of chunkNums) {
    writeFileSync(
      repoPath(`data/details/chunk_${chunkNum}.json`),
      JSON.stringify(detailChunks.get(chunkNum)),
      "utf8"
    );
  }

  const discoveredChunks = walkFiles("data/details")
    .filter(rel => /^data\/details\/chunk_\d+\.json$/.test(rel))
    .map(rel => rel.slice("data/".length))
    .sort((a, b) => Number(a.match(/chunk_(\d+)/)[1]) - Number(b.match(/chunk_(\d+)/)[1]));
  const manifestFileList = Array.from(
    new Set([...REQUIRED_MANIFEST_FILES, ...discoveredChunks, ...Object.keys(manifest.files || {})])
  );
  const nextFiles = {};
  for (const fname of manifestFileList) {
    nextFiles[fname] = sha256Prefix32(repoPath("data", fname));
  }
  const nextManifest = {
    version: manifest.version,
    files: nextFiles
  };
  writeFileSync(repoPath("data/catalog_manifest.json"), JSON.stringify(nextManifest), "utf8");

  return {
    recordCount: fullItems.length,
    chunkCount: chunkNums.length,
    scheduledCount: Object.keys(calendarSchedule).length,
    derivedAnnualLabels,
    syncedGuideTimingLabels,
    manifestFiles: Object.keys(nextFiles).length
  };
}

if (isDirectExecution(import.meta.url)) {
  const summary = runBuild();
  console.log(
    `[BUILD OK] ${summary.recordCount} records -> timing_windows.json, mafatih_index.json, ` +
    `${summary.chunkCount} detail chunks, calendar_schedule.json (${summary.scheduledCount} rules), ` +
    `hijri_day_buckets.json, catalog_manifest.json (${summary.manifestFiles} SHA-256 prefixes); ` +
    `${summary.derivedAnnualLabels} annual label_ar updated, ` +
    `${summary.syncedGuideTimingLabels} guide.performance labels synced`
  );
}
