import { isDirectExecution, loadCoreDatasets, readJson, readText } from "./lib/load-data.mjs";

const ARABIC_LETTER_RE = /[\u0600-\u06FF]/;

// Disallowed Persian / Urdu Unicode letters in Arabic devotional datasets and HTML UI:
// پ چ ژ گ ک ی ۀ ہ ھ ۂ ے
const PERSIAN_CHAR_RE = /[\u067E\u0686\u0698\u06AF\u06A9\u06CC\u06C0\u06C1\u06BE\u06C2\u06D2]/;

// Persian devotional/calendar words and broken phrasing tokens that must not appear in Arabic copy
const PERSIAN_WORD_RE = /(?:نماز|روزه|خواندن|بخواند|بگوید|می‌شود|چهارشنبه|پنجشنبه|دوشنبه|سه‌شنبه|یکشنبه|هفتگی|ماهانه|روزانه|سالانه)/;
const BROKEN_PHRASING_TOKENS = [
  "معروف إلى",
  "اميرالمؤ منين",
  "ساير أعمال",
  "صلوات ركعتية (نماز)"
];

// Raw editorial markup tokens banned in PR #198
const EDITORIAL_TOKENS = ["++[", "((منه ))]"];

const FULL_TEXT_FIELDS = [
  "title",
  "about",
  "arabic_text",
  "type",
  "temporal",
  "subtemporal",
  "book",
  "part",
  "main"
];

const HTML_PAGES = [
  "index.html",
  "calendar.html",
  "library.html",
  "tracker.html",
  "settings.html"
];

function checkString(location, text, errors, options = {}) {
  if (typeof text !== "string" || !text) return;
  const charMatch = text.match(PERSIAN_CHAR_RE);
  if (charMatch) {
    errors.push(`${location}: contains Persian/Urdu character '${charMatch[0]}' (U+${charMatch[0].codePointAt(0).toString(16).toUpperCase()})`);
  }
  if (!options.skipPersianWords) {
    const wordMatch = text.match(PERSIAN_WORD_RE);
    if (wordMatch) {
      errors.push(`${location}: contains Persian term '${wordMatch[0]}'`);
    }
    for (const token of BROKEN_PHRASING_TOKENS) {
      if (text.includes(token)) {
        errors.push(`${location}: contains broken phrasing token '${token}'`);
      }
    }
  }
  for (const token of EDITORIAL_TOKENS) {
    if (text.includes(token)) {
      errors.push(`${location}: contains raw editorial markup '${token}'`);
    }
  }
}

function walkJsonStrings(location, value, errors, options = {}) {
  if (typeof value === "string") {
    checkString(location, value, errors, options);
  } else if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      walkJsonStrings(`${location}[${i}]`, value[i], errors, options);
    }
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      walkJsonStrings(`${location}.${k}`, v, errors, options);
    }
  }
}

export function validateOrthography(datasets) {
  const errors = [];
  const { full, sources, timing } = datasets ?? loadCoreDatasets();

  // 1. Check mafatih_full.json (including PR #198 placeholder-entry & editorial guards)
  for (const item of full) {
    const id = item.id;
    const text = typeof item.arabic_text === "string" ? item.arabic_text : "";

    if (
      item.entry_kind === "practice" &&
      item.content_status === "complete" &&
      !ARABIC_LETTER_RE.test(text.trim())
    ) {
      errors.push(`ID ${id}: complete practice has arabic_text without Arabic letters`);
    }

    for (const field of FULL_TEXT_FIELDS) {
      checkString(`data/mafatih_full.json ID ${id}.${field}`, item[field], errors);
    }
    if (item.execution_window?.label_ar) {
      checkString(`data/mafatih_full.json ID ${id}.execution_window.label_ar`, item.execution_window.label_ar, errors);
    }
    if (item.guide) {
      walkJsonStrings(`data/mafatih_full.json ID ${id}.guide`, item.guide, errors);
    }
    if (item.fadila) {
      checkString(`data/mafatih_full.json ID ${id}.fadila`, item.fadila, errors);
    }
    if (item.after_ziyarah) {
      checkString(`data/mafatih_full.json ID ${id}.after_ziyarah`, item.after_ziyarah, errors);
    }
  }

  // 2. Check other runtime JSON datasets
  walkJsonStrings("data/sources_catalog.json", sources, errors);
  walkJsonStrings("data/timing_windows.json", timing, errors);
  walkJsonStrings("data/hijri_months.json", readJson("data/hijri_months.json"), errors);
  // City proper nouns (e.g. Dushanbe = دوشنبه) are checked for Persian Unicode chars/editorial tokens only
  walkJsonStrings("data/cities.json", readJson("data/cities.json"), errors, { skipPersianWords: true });
  walkJsonStrings("manifest.json", readJson("manifest.json"), errors);

  // 3. Check user-facing HTML pages
  for (const page of HTML_PAGES) {
    checkString(page, readText(page), errors);
  }

  return {
    name: "orthography",
    ok: errors.length === 0,
    errors,
    summary: `${full.length} devotional records, 5 runtime JSONs, and ${HTML_PAGES.length} HTML pages clean of Persian/editorial/placeholder defects`
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = validateOrthography();
  if (!res.ok) {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
  console.log(`[PASS] ${res.name}: ${res.summary}`);
}
