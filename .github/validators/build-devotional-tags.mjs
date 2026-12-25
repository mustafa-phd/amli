import { writeFileSync } from "node:fs";
import { isDirectExecution, readJson, repoPath } from "./lib/load-data.mjs";
import { getCanonicalShelf, isCompositeBleedMain, normArSearch } from "../../assets/js/search-helpers.js";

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

export const IMAM_TAGS = Object.freeze([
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
export const DEATH_TAGS = Object.freeze(["الموت", "الجنازة", "الأموات"]);
export const DEATH_TAG_SET = new Set(DEATH_TAGS);
export const FEVER_TAG = "الحمى";

const SHELF_CANONICAL_TAGS = Object.freeze({
  "الزيارات": ["الزيارة"],
  "الأحراز والعوذات": ["التحصين", "الحفظ", "الأمان"],
  "الصلوات المستحبة": ["الصلاة"],
  "الصلوات على المعصومين": ["الصلاة على المعصومين"],
  "المناجاة": ["التضرع", "الدعاء"],
  "الاستخارة والتفاؤل": ["الاستخارة", "التفاؤل"],
  "التعقيبات والأذكار": ["التعقيبات", "الأذكار"],
  "أعمال ومناسك": ["الأعمال والمناسك"],
  "تعلم": ["الآداب والأحكام"],
  "آداب وأدعية الموت": ["الموت", "الأموات", "الجنازة"],
  "خواص السور والآيات": ["القرآن", "السور والآيات", "خواص السور"],
  "الأدعية المأثورة": ["الدعاء"],
  "أدعية الحوائج والفرج": ["قضاء الحوائج", "الفرج"],
  "أدعية الآلام والأسقام": ["الشفاء", "المرض", "العافية"]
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
export function extractStructuredHijriMonths(item) {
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
export function extractExactHijriMonthDays(item) {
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
export function isFridayEveEntry(item) {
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
export function isFridayDayEntry(item) {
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
      if (/عاشوراء/.test(titleNorm)) addUnique("عاشوراء");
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
      /سيد الشهداء/g,
      /(?:ال|لل)امام الحسين/g,
      /زياره الحسين/g,
      /زياره وارث/g,
      /زياره عاشوراء/g,
      /زياره الاربعين/g,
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
      /(?:ال|لل)امام علي(?: عليه| عليهما| عليهم|$|\s)/g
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
      /دعاء الندبه/g,
      /دعاء عظم البلاء/g,
      /دعاء عهد(?! الميت)(?=$|[\s،.:؛()«»\-/])/g,
      /مولانا القايم/g,
      /دعاء في زمن الغيبه/g
    ]
  },
  {
    tag: "فاطمة الزهراء",
    patterns: [
      /(?:(?:السيده |للسيده |بالسيده ))?فاطمه الزهراء/g,
      /(?:السيده |للسيده |بالسيده )فاطمه/g,
      /(?:السيده |للسيده |بالسيده )الزهراء/g,
      /فاطمه عليها السلام/g,
      /تسبيح الزهراء/g,
      /الزهراء/g
    ]
  },
  {
    tag: "النبي محمد",
    patterns: [
      /خاتم الانبياء/g,
      /رسول الله/g,
      /(?:ال|لل)نبي الاكرم/g,
      /(?:ال|لل)نبي محمد/g,
      /(?:ال|لل)نبي صلي الله/g,
      /ولاده النبي/g,
      /في مدح النبي/g,
      /زياره النبي/g,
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
  let working = normArSearch(`${item?.title || ""} ${item?.about || ""}`);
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

/**
 * Derive secondary topical tags from structured fields (`category`, `title`, `about`,
 * `home_section`, `requires_wudu`, `execution_window`, and safe non-composite `main`).
 * Sensitive topics (`الموت`, `الجنازة`, `الأموات`, `الحمى`) are strictly scoped to
 * `category`, `title`, and `about`.
 */
export function deriveSecondaryTopicalTags(item, imamTags = deriveImamTags(item)) {
  const tags = [];
  const cat = getCanonicalShelf(item);
  const rawAbout = typeof item?.about === "string" ? item.about.trim() : "";
  const colonIdx = rawAbout.indexOf(":");
  const strippedAbout = colonIdx !== -1 ? rawAbout.slice(colonIdx + 1).trim() : rawAbout;
  const titleAbout = normArSearch(`${item?.title || ""} ${strippedAbout}`);
  const ew = item?.execution_window || {};
  const months = extractStructuredHijriMonths(item);

  // Exclude broad/composite main titles that cause topic bleed
  const rawMain = typeof item?.main === "string" ? item.main.trim() : "";
  const safeMain = isCompositeBleedMain(rawMain) ? "" : normArSearch(rawMain);
  const topicalText = safeMain ? `${titleAbout} ${safeMain}` : titleAbout;

  // Sensitive topic: Death / Funeral / Deceased (strictly category + title + about)
  if (isDeathTopicEntry(item)) {
    if (cat === "آداب وأدعية الموت" || hasArWord(titleAbout, "الموت|موت|احتضار|محتضر|المحتضر|ليله الدفن")) {
      tags.push("الموت");
    }
    if (cat === "آداب وأدعية الموت" || hasArWord(titleAbout, "جنازه|الجنازه|تشييع|التشييع|تلقين|التلقين|الدفن")) {
      tags.push("الجنازة");
    }
    if (cat === "آداب وأدعية الموت" || hasArWord(titleAbout, "اموات|الاموات|للاموات|موتي|الموتي|ميت|الميت|للميت|قبور المومنين|اهل القبور|ليله الدفن")) {
      tags.push("الأموات");
    }
  }

  // Sensitive topic: Fever (strictly category + title + about)
  if (isFeverTopicEntry(item)) {
    tags.push(FEVER_TAG);
  }

  // Healing / Illness / Wellbeing
  if (
    cat === "أدعية الآلام والأسقام" ||
    hasArWord(
      titleAbout,
      "شفاء|الشفاء|مرض|المرض|مريض|المريض|امراض|الامراض|علل|العلل|سقم|السقم|اسقام|الاسقام|داء|الم|الالم|الام|الالام|صداع|الصداع|وجع|الوجع|سعال|السعال|حمي|الحمي|برص|البرص|قولنج|القولنج|زحير|الزحير|عافيه|العافيه|الاسنان|الشقيقه|البطن|البصر|العشي|الصدر|اورام|الثاليل|الجرب|الولاده"
    )
  ) {
    tags.push("الشفاء", "المرض", "العافية");
  } else if (/التربه المقدسه/.test(titleAbout)) {
    tags.push("الشفاء");
  }

  // Protection / Amulets / Magic (Sorcery) / Envy / Evil Eye
  const fullText = normArSearch(`${item?.title || ""} ${strippedAbout} ${item?.fadila || ""} ${item?.arabic_text || ""}`);
  const metaText = normArSearch(`${item?.title || ""} ${strippedAbout} ${item?.fadila || ""}`);
  const isSorceryEntry = /(?:ابطال|دفع|شر)\s+السحر|والحسد\s+والسحر|سحر\s+كل\s+ساحر|الشياطين\s+والسحره/.test(fullText);
  if (isSorceryEntry) {
    tags.push("إبطال السحر", "دفع السحر", "التحصين", "الحفظ");
  }
  if (hasArWord(metaText, "حسد|الحسد|حاسد|الحاسد|حسود|الحسود|معوذتين|المعوذتين|الفلق")) {
    tags.push("الحسد", "التحصين", "الحفظ");
  }
  const evilEyeText = titleAbout.replace(/(?:^|[\s،.:؛()«»\-/])[وبلكف]?الم العين(?=$|[\s،.:؛()«»\-/])/g, " ");
  if (hasArWord(evilEyeText, "العين|عين الحاسد")) {
    tags.push("العين", "التحصين", "الحفظ");
  }
  if (
    cat === "الأحراز والعوذات" ||
    hasArWord(titleAbout, "حرز|الحرز|عوذه|العوذه|تعويذ|التعويذ|تعويذه|التعويذه|حجاب|تحصين|التحصين|حفظ|الحفظ|امان|الامان|الشياطين|اللصوص|العقرب|وسوسه|الخوف") ||
    /دفع البلاء/.test(titleAbout)
  ) {
    tags.push("التحصين", "الحفظ", "الأمان");
  }
  if (/دفع البلاء|عظم البلاء|والبلاء|اهل البلاء/.test(titleAbout) || hasArWord(titleAbout, "بليات|بليه|مصيبه|افات")) {
    tags.push("دفع البلاء");
  }

  // Sustenance / Debt / Relief / Needs
  if (hasArWord(topicalText, "الدين|الديون") || /قضاء الدين|اداء الدين/.test(topicalText)) {
    tags.push("قضاء الدين", "الفرج");
  }
  if (hasArWord(topicalText, "رزق|الرزق|المعيشه|الفقر|الغني|بركه|البركه")) {
    tags.push("الرزق", "البركة");
  }
  if (hasArWord(topicalText, "هم|الهم|غم|الغم|كرب|الكرب|كربه|الكربه|حزن|الحزن|ضيق|الضيق|شدايد|الشدايد|شده|الشده|عسره|العسره|ظلم|الظلم|بلاء|البلاء|فرج|الفرج")) {
    tags.push("الهم والغم", "الفرج");
  }
  if (cat === "أدعية الحوائج والفرج" || hasArWord(topicalText, "حوايج|الحوايج|حاجه|الحاجه|مهمات|المهمات|تيسير|الاستجابه")) {
    tags.push("قضاء الحوائج", "الفرج");
  }

  // Night prayer / Tahajjud / Pre-dawn Suhur (disjoint from sorcery)
  const isRamadanSahar = !isSorceryEntry && (
    (months.includes(9) && hasArWord(titleAbout, "سحر|السحر|اسحار|الاسحار")) ||
    /اسحار شهر رمضان|السحر.*رمضان/.test(topicalText)
  );
  const isNightPrayerOrSahar = !isSorceryEntry && (
    hasArWord(titleAbout, "صلاه الليل|نافله الليل") ||
    hasArWord(titleAbout, "التهجد|تهجد|وتر|الوتر|الشفع|اسحار|الاسحار") ||
    isRamadanSahar
  );
  if (isRamadanSahar) {
    tags.push("أسحار رمضان", "وقت السحر");
  }
  if (isNightPrayerOrSahar) {
    tags.push("صلاة الليل", "التهجد", "وقت السحر");
  }

  // Travel (exclude historical/narrative reference notes such as #290)
  const isNarrativeTravelNote =
    item?.entry_kind === "reference_note" ||
    (cat === "تعلم" && item?.type === "سور وآيات ومرويات ومقدمات");
  if (!isNarrativeTravelNote && (hasArWord(topicalText, "سفر|السفر|مسافر|المسافر|ركوب") || /الخروج من المنزل/.test(topicalText))) {
    tags.push("السفر", "الحفظ");
  }

  // Sleep / Bedtime (single canonical tag per concept; exclude waking-up duas)
  const isWakingUpEntry = hasArWord(titleAbout, "استيقاظ|الاستيقاظ");
  if (!isWakingUpEntry && (item?.home_section === "bedtime" || hasArWord(titleAbout, "النوم|المنام|الارق"))) {
    tags.push("قبل النوم");
  }

  // Family, Study & Life Intent Topics
  if (hasArWord(titleAbout, "الوالدين|لوالديه|والديه|الابوين")) {
    tags.push("الوالدين");
  }
  if (hasArWord(titleAbout, "استخاره|الاستخاره")) {
    tags.push("الاستخارة");
  }
  if (hasArWord(titleAbout, "الفهم|الذهن|الحافظه|النسيان|مطالعه|المطالعه") || /لزياده العلم/.test(titleAbout)) {
    tags.push("الفهم", "الدراسة");
  }
  if (hasArWord(titleAbout, "الزفاف|الزواج|زواج|التزويج")) {
    tags.push("الزواج");
  }
  if (hasArWord(titleAbout, "الولاده|ولدها|ذريه|الذريه|العقيقه")) {
    tags.push("الذرية");
  }

  // Morning & Evening
  if (/الصباح والمساء|بعد صلاه الصبح|بعد الفجر|بعد المغرب/.test(topicalText) || hasArWord(topicalText, "الصباح|المساء")) {
    tags.push("الصباح والمساء");
  }

  // Fasting (explicit fasting, suhur, iftar, or Ramadan virtue entries)
  if (isRamadanSahar || hasArWord(titleAbout, "صيام|الصيام|صوم|الصوم|افطار|الافطار|سحور|السحور|صايم") || /فضيله شهر رمضان/.test(titleAbout)) {
    tags.push("الصيام");
  }

  // Forgiveness / Repentance
  if (hasArWord(titleAbout, "استغفار|الاستغفار|استغفر|توبه|التوبه|ذنب|ذنوب|الذنوب|ذنوبي|مغفره|المغفره|عفو|عفوك|التايبين|المذنبين")) {
    tags.push("الاستغفار", "التوبة");
  }

  // Prostration of gratitude
  if (/سجده الشكر|سجود الشكر/.test(titleAbout) || /سجدة الشكر|سجود الشكر/.test(item?.execution_window?.label_ar || "")) {
    tags.push("سجدة الشكر");
  }

  // Salawat on the Prophet (explicit Prophet salawat only; not Imam salawat)
  const openingText = normArSearch((item?.arabic_text || "").slice(0, 220));
  const isProphetSalawatInCat =
    cat === "الصلوات على المعصومين" &&
    (!Array.isArray(imamTags) || imamTags.length === 0) &&
    /(?:اللهم صل علي محمد(?! بن علي)|يصلون علي النبي)/.test(openingText);
  if (/(?:فضيله صلوات|(?:ال)?صل(?:اه|وات) علي النبي)/.test(titleAbout) || isProphetSalawatInCat) {
    tags.push("الصلاة على النبي");
  }

  // Tasbih / Dhikr / Taqibat (exclude Istikhara shelf such as bead Istikhara #479)
  if (
    cat !== "الاستخارة والتفاؤل" &&
    (
      hasArWord(titleAbout, "تسبيح|التسبيح|تسبيحات|التسبيحات|تهليل|تهليلات|حوقله|اذكار|الاذكار") ||
      (cat === "التعقيبات والأذكار" && hasArWord(titleAbout, "ذكر|الذكر")) ||
      /بذكر الحوقله|ذكر الله/.test(titleAbout)
    )
  ) {
    tags.push("التسبيح", "الأذكار");
  }
  if (cat === "التعقيبات والأذكار" || hasArWord(titleAbout, "تعقيب|التعقيب|تعقيبات|التعقيبات") || /بعد كل صلاه|بعد الفريضه|عقب الصلوات/.test(titleAbout)) {
    tags.push("التعقيبات", "الأذكار");
  }

  // Quran / Surahs
  if (cat === "خواص السور والآيات" || hasArWord(titleAbout, "سوره|السوره|سور|السور|ايه|ايات|الايات|القران|تلاوه|ختم")) {
    tags.push("القرآن", "السور والآيات");
  }

  // Mosques & Shrine Cities (shrine-city tags strictly scoped to Ziyarah shelf)
  if (/مسجد الكوفه/.test(topicalText) || rawMain.includes("مسجد الكوفة")) tags.push("مسجد الكوفة");
  if (/مسجد السهله/.test(titleAbout)) tags.push("مسجد السهلة");
  const titleNorm = normArSearch(item?.title || "");
  if (cat === "الزيارات") {
    const imamSet = new Set(Array.isArray(imamTags) ? imamTags : []);
    if (
      (imamSet.has("الإمام الحسين") || imamSet.has("أبو الفضل العباس")) &&
      !/عند قبر امير المومنين/.test(titleAbout)
    ) {
      tags.push("كربلاء");
    }
    if (imamSet.has("أمير المؤمنين")) {
      tags.push("النجف");
    }
    if (imamSet.has("الإمام الكاظم") || imamSet.has("الإمام الجواد")) {
      tags.push("الكاظمية");
    }
    if (imamSet.has("الإمام الرضا")) {
      tags.push("مشهد");
    }
    if (/السيده المعصومه|فاطمه المعصومه/.test(titleAbout)) {
      tags.push("فاطمة المعصومة", "قم");
    }
    if (
      imamSet.has("الإمام الهادي") ||
      imamSet.has("الإمام العسكري") ||
      /سامراء|سرداب|السرداب/.test(topicalText)
    ) {
      tags.push("سامراء");
    }
    if (
      imamSet.has("الإمام الحسن") ||
      imamSet.has("الإمام السجاد") ||
      imamSet.has("الإمام الباقر") ||
      imamSet.has("الإمام الصادق") ||
      /البقيع|ابراهيم بن رسول الله|فاطمه بنت اسد/.test(titleAbout)
    ) {
      tags.push("البقيع", "المدينة المنورة");
    }
    if (
      imamSet.has("فاطمة الزهراء") ||
      (imamSet.has("النبي محمد") && !/ولاده النبي|الزياره الجامعه/.test(titleAbout)) ||
      /السيد حمزه|شهداء احد/.test(titleAbout)
    ) {
      tags.push("المدينة المنورة");
    }
  } else if (/المدينه المنوره/.test(titleNorm)) {
    tags.push("المدينة المنورة");
  }

  // Prayer / Topical Wudu & Purity (strictly topical — never from requires_wudu prerequisite)
  const prayerTitleAbout = normArSearch(
    `${item?.title || ""} ${strippedAbout.replace(/مأخوذ\s+من\s+[^،.\n]+/g, " ")}`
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
  if (hasArWord(titleAbout, "وضوء|الوضوء")) {
    tags.push("الوضوء", "الطهارة");
  } else if (hasArWord(titleAbout, "طهاره|الطهاره") || (hasArWord(titleNorm, "غسل|الغسل") && !isDeathTopicEntry(item))) {
    tags.push("الطهارة");
  }

  // Ethics / Etiquette (exclude illness shelf such as #538 "في آداب الآلام والأسقام")
  if (cat === "تعلم" || (cat !== "أدعية الآلام والأسقام" && hasArWord(titleAbout, "اداب|الاداب|اخلاق|الاخلاق|مكارم"))) {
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
export function buildTagsForItem(item) {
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

export function runTagBuild() {
  const full = readJson("data/mafatih_full.json");
  let changed = 0;
  for (const item of full) {
    const nextTags = buildTagsForItem(item);
    if (JSON.stringify(item.tags) !== JSON.stringify(nextTags)) {
      item.tags = nextTags;
      changed++;
    }
  }
  writeFileSync(repoPath("data/mafatih_full.json"), JSON.stringify(full, null, 2) + "\n", "utf8");
  return { total: full.length, changed };
}

if (isDirectExecution(import.meta.url)) {
  const { total, changed } = runTagBuild();
  console.log(`[TAGS OK] ${total} records processed (${changed} updated) -> data/mafatih_full.json`);
}
