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

// Arabic diacritics/tatweel stripped when inspecting token boundaries
const ARABIC_DIACRITICS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const EDGE_PUNCT_RE = /^[«»"'()\[\]{}،.؛:؟!*\-–—]+|[«»"'()\[\]{}،.؛:؟!*\-–—]+$/g;

// Explicit allowlist of valid classical Arabic words starting with لا/ولا (stripped of diacritics)
// and classical prepositional/emphatic لِـ/لَـ + bare alif spellings where hamza is omitted.
const VALID_LA_PREFIX_WORDS = new Set([
  // Valid Arabic root words starting with لا / ولا
  "لائحة", "لائذ", "لائم", "لابتيها", "لاجئا", "لاحظتها", "لاحق", "لاحقون",
  "لاذ", "لامة", "ولاء", "ولائي", "ولاة", "ولاحظته", "ولادة", "ولادته",
  "ولادتها", "ولايتك", "ولايتكم",
  // Valid classical prepositional لِـ or emphatic لَـ + alif (hamza omitted in Mafatih script)
  "لابتداء", "لابي", "لات", "لاجابتي", "لاحد", "لاحمده", "لاداء", "لادم",
  "لارتاب", "لاسباب", "لاسعافك", "لاشرف", "لاعدائك", "لاعدائكم", "لاغلبن",
  "لالقيت", "لامارة", "لامتك", "لامر", "لامرئ", "لامرك", "لامركم", "لامره",
  "لان", "لانابتي", "لاناتك", "لانتهاز", "لانعامك", "لانك", "لانها", "لاهلها", "لاولي",
  "لاوليآئك", "لاوليائك", "لاوليائكم", "لايات", "لاية", "لايوب",
  "ولاخواني", "ولاخيك", "ولامير"
]);

// Valid prefixed/suffixed forms of الله (diacritic-stripped)
const VALID_ALLAH_TOKEN_RE = /^(?:و|ب|ت|ف|ك|أ|ا|فو|وب|وك|أف|فب)?اللهم?$/;
// Non-divine-name Arabic words whose diacritic-stripped form happens to contain "الله"
const VALID_ALLAH_SUBSTRING_WORDS = new Set([
  "اللهيف" // اللَّهيفِ (the distressed/grieved)
]);

// Split final hamza preceded by whitespace (e.g., "شَيْي ءٍ", "بِالْمَجيي ءِ"),
// while allowing word-initial hamza like "ءَاَدْخُلُ".
const SPLIT_FINAL_HAMZA_RE = /(\S+)\s+(ء[\u064B-\u065F\u0670]*)(?=\s|$|[،.؛:؟!«»()\[\]])/;

// Space immediately before an Arabic combining diacritic
const SPACE_BEFORE_DIACRITIC_RE = /\s[\u064B-\u065F\u0670]/;

// Conflicting double vowel diacritics on the same base letter (two vowel marks in a row, or vowel + shadda + vowel)
const DOUBLE_VOWEL_DIACRITIC_RE = /[\u064B-\u0650\u0652]{2,}|[\u064B-\u0650\u0652]\u0651[\u064B-\u0650\u0652]/;

// Raw editorial separator markers forbidden in devotional texts and guides
const RAW_SEPARATOR_RE = /[#*]/;

// Sukun-as-hamza Iranian typesetting sequence (e.g., الاْرض، الاْخرة)
const SUKUN_AS_HAMZA_RE = /لاْ/;

// Common split devotional words (diacritic-insensitive patterns on raw text)
const SPLIT_DEVOTIONAL_WORD_RE = /(?:^|[\s«»"'()\[\]{}،.؛:؟!])(?:[إاأ][\u064B-\u065F]*\s+لا[\u064B-\u065F\u0651]*|ذ[\u064B-\u065F]*\s+نوب[ي\u064B-\u065F]|ا?لل[\u064B-\u065F\u0651]*-?\s+هم[\u064B-\u065F\u0651]*|و?الا[\u064B-\u065F]*\s+(?:يمان|خر[ةهي]|ثام|فات|ختر|صوات|خلاص|سلام))(?=$|[\s«»"'()\[\]{}،.؛:؟!])/;

// Common fused devotional tokens (checked against diacritic-stripped tokens)
const FUSED_DEVOTIONAL_TOKEN_RE = /(?:عليها?السلام|عليهمالسلام|آلمحمد|ياارحم|ارحمالراحمين|اميرالمؤمنين|الرحمنالرحيم|ذ[او]الجلال|ذ[او]الجود|ذ[او]المن|ذ[او]الطول|ذ[او]العز|ذ[او]الفضل|منالغافلين|يومالدين|سبحانالقائم|سبحانالواحد|فشكرهموشكرهالمؤمنون|الصالحينباذنك|عظمتالمصيبة|انابةالمخبتين|نساءالعالمين)/;

// Verified classical Arabic allowlist of valid mid-word Alif Madda (diacritic-stripped)
const ALLOWED_MID_WORD_MADDA = new Set([
  // Prefix + آل / آله
  "وآل", "وآله", "وآلكما", "وآلهما", "بآل", "وبآل", "لآل", "ولآل",
  // Prefix + آية / آيات / آي
  "وآية", "وآيات", "بآية", "الآية", "الآيتين", "الآيات", "والآيات", "وآياتك", "لآياتك", "بآياتك", "الآي",
  // Prefix + آخرة / آخر
  "الآخرة", "والآخرة", "وآخرة", "وآخرتي", "وآخر", "وآخره", "وآخرهم", "الآخرين", "والآخرين", "والآخرون", "الآخر", "والآخر",
  // Prefix + آلام / آداب / آلاء / آفات
  "الآلام", "والآلام", "للآلام",
  "بالآداب", "والآداب", "وآداب", "لآداب", "الآداب",
  "الآلاء", "والآلاء", "بآلائك", "ولآلائك", "وآلائك",
  "الآفات", "والآفات", "وآفات", "وآفة", "بآفات", "بالآفات",
  // Prefix + true initial-madda stems
  "وآتنا", "وآتيت", "وآتيته", "وآتيتما",
  "وآمن", "وآمنت", "الآمنين", "فآمنا", "والآمن", "الآمن",
  "لآدم", "كآدم",
  "وآثارها", "والآثار", "الآثار",
  "الآحاد",
  "الآملين", "وآملكم", "الآمال", "وآمالي",
  "والآصال", "الآصال",
  "الآفاق",
  "وآواني", "وآوني",
  "وآلة",
  "وآذاني",
  "وآجلا",
  "وآنس", "وآنسنا",
  "الآثام", "والآثام",
  "الآصار",
  "الآلهة",
  "وآبائي", "وآبائنا", "آبائنا", "آبائك", "آبائه",
  "فآب",
  "الآزفة",
  "والآمر",
  // Root-internal true hamza+alif -> آ
  "القرآن", "بالقرآن", "والقرآن", "وبالقرآن", "قرآنه", "قرآن",
  "للثآليل", "الثآليل",
  "المآثم", "مآثم",
  "مآبي", "المآب", "مآب",
  "ظمآن", "الظمآن",
  "مرآة", "المرآة"
]);

// Explicit truncation / omission markers forbidden in complete practices
const TRUNCATION_MARKER_RE = /\.\.\.|…|إلى\s*آخره|الى\s*آخره|إلى\s*اخره|الى\s*اخره|(?:^|[\s،.(«])(?:إلخ|الخ)(?=$|[\s،.)»])/;

function stripArabicDiacritics(str) {
  return str.replace(ARABIC_DIACRITICS_RE, "");
}

function hasUnbalancedParentheses(str) {
  let depth = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === "(") depth++;
    else if (str[i] === ")") {
      depth--;
      if (depth < 0) return true;
    }
  }
  return depth !== 0;
}

function checkArabicOrthographyField(location, text, errors, { checkRawSeparators = false } = {}) {
  if (typeof text !== "string" || !text) return;

  const sbdMatch = text.match(SPACE_BEFORE_DIACRITIC_RE);
  if (sbdMatch) {
    errors.push(`${location}: contains space before combining diacritic`);
  }

  const dvMatch = text.match(DOUBLE_VOWEL_DIACRITIC_RE);
  if (dvMatch) {
    errors.push(`${location}: contains conflicting double vowel diacritics '${dvMatch[0]}'`);
  }

  if (checkRawSeparators) {
    const sepMatch = text.match(RAW_SEPARATOR_RE);
    if (sepMatch) {
      errors.push(`${location}: contains raw separator marker '${sepMatch[0]}'`);
    }
  }

  if (hasUnbalancedParentheses(text)) {
    errors.push(`${location}: contains unbalanced parentheses`);
  }

  if (SUKUN_AS_HAMZA_RE.test(text)) {
    errors.push(`${location}: contains Iranian sukun-as-hamza sequence 'لاْ'`);
  }

  const splitMatch = text.match(SPLIT_DEVOTIONAL_WORD_RE);
  if (splitMatch) {
    errors.push(`${location}: contains split devotional word '${splitMatch[0].trim()}'`);
  }

  for (const rawTok of text.split(/[\s«»"'()\[\]{}،.؛:؟!*\-–—#]+/)) {
    if (!rawTok) continue;
    const tok = rawTok.replace(EDGE_PUNCT_RE, "");
    if (!tok) continue;
    const clean = stripArabicDiacritics(tok);

    if (clean.indexOf("آ") > 0 && !ALLOWED_MID_WORD_MADDA.has(clean)) {
      errors.push(`${location}: contains non-allowlisted mid-word Alif Madda '${tok}'`);
    }

    if (FUSED_DEVOTIONAL_TOKEN_RE.test(clean)) {
      errors.push(`${location}: contains fused devotional word '${tok}'`);
    }
  }
}

function checkCompletePracticeArabicText(id, text, errors) {
  const location = `data/mafatih_full.json ID ${id}.arabic_text`;

  // 1. Truncation markers
  const truncMatch = text.match(TRUNCATION_MARKER_RE);
  if (truncMatch) {
    errors.push(`${location}: contains truncation marker '${truncMatch[0].trim()}'`);
  }

  // 2. Split final hamzas
  const hamzaMatch = text.match(SPLIT_FINAL_HAMZA_RE);
  if (hamzaMatch) {
    errors.push(`${location}: contains split final hamza '${hamzaMatch[0]}'`);
  }

  // 3. Token-level fused negation (و)?لا and fused الله checks
  for (const rawTok of text.split(/[\s«»"'()\[\]{}،.؛:؟!*\-–—]+/)) {
    if (!rawTok) continue;
    const tok = rawTok.replace(EDGE_PUNCT_RE, "");
    if (!tok) continue;
    const clean = stripArabicDiacritics(tok);

    if (/^و?لا.+/.test(clean) && !VALID_LA_PREFIX_WORDS.has(clean)) {
      errors.push(`${location}: contains unallowlisted fused negation token '${tok}'`);
    }

    if (
      clean.includes("الله") &&
      !VALID_ALLAH_TOKEN_RE.test(clean) &&
      !VALID_ALLAH_SUBSTRING_WORDS.has(clean)
    ) {
      errors.push(`${location}: contains fused Allah boundary '${tok}'`);
    }
  }
}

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

    if (item.entry_kind === "practice") {
      if (item.content_status !== "complete") {
        errors.push(`ID ${id}: practice must have content_status === "complete" (got ${JSON.stringify(item.content_status)})`);
      }
      if (!ARABIC_LETTER_RE.test(text.trim())) {
        errors.push(`ID ${id}: practice has arabic_text without Arabic letters`);
      } else {
        checkCompletePracticeArabicText(id, text, errors);
      }
    }

    for (const field of FULL_TEXT_FIELDS) {
      const loc = `data/mafatih_full.json ID ${id}.${field}`;
      checkString(loc, item[field], errors);
      checkArabicOrthographyField(loc, item[field], errors, { checkRawSeparators: field === "arabic_text" });
    }
    if (item.execution_window?.label_ar) {
      checkString(`data/mafatih_full.json ID ${id}.execution_window.label_ar`, item.execution_window.label_ar, errors);
    }
    if (item.guide) {
      walkJsonStrings(`data/mafatih_full.json ID ${id}.guide`, item.guide, errors);
      for (const [gk, gv] of Object.entries(item.guide)) {
        if (typeof gv === "string") {
          checkArabicOrthographyField(`data/mafatih_full.json ID ${id}.guide.${gk}`, gv, errors, { checkRawSeparators: true });
        }
      }
    }
    if (item.fadila) {
      checkString(`data/mafatih_full.json ID ${id}.fadila`, item.fadila, errors);
      checkArabicOrthographyField(`data/mafatih_full.json ID ${id}.fadila`, item.fadila, errors);
    }
    if (item.after_ziyarah) {
      checkString(`data/mafatih_full.json ID ${id}.after_ziyarah`, item.after_ziyarah, errors);
      checkArabicOrthographyField(`data/mafatih_full.json ID ${id}.after_ziyarah`, item.after_ziyarah, errors);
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
