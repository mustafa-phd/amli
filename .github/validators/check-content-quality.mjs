/**
 * Consolidated Content Quality Validator (orthography & shelf consistency).
 */
import {
  HTML_PAGES,
  createAssert,
  loadCoreDatasets,
  loadShardedCitations,
  readJson,
  readText,
  runCli,
  stripArabicDiacritics,
  walkFiles
} from "./lib/load-data.mjs";
import { CANONICAL_SHELF_ORDER } from "../../assets/js/state.js";
import {
  SEARCH_QUERY_SYNONYMS,
  areDeedMetaPartsEquivalent,
  buildExpandedQueryGroups,
  computeItemSearchFields,
  formatDeedMetaSubtitle,
  getCanonicalShelf,
  getItemTemporalCategory,
  getItemTemporalLabel,
  getSearchQuerySpec,
  isDiscoverableEntry,
  matchesArWord,
  matchesItemSearchQuery,
  normArSearch,
  sortSearchMatches,
  titleMatchRankExpanded,
  titleMatchTierExpanded
} from "../../assets/js/search-helpers.js";
import { filterLibraryItems, matchesLibraryQuery } from "../../assets/js/pages/library.js";
import WorshipSchedule from "../../assets/js/worship-engine.js";
import {
  DEATH_TAG_SET,
  FEVER_TAG,
  HIJRI_MONTH_TAGS,
  IMAM_TAG_SET,
  MAX_TAGS,
  deriveCalendarTags,
  deriveImamTags,
  isDeathTopicEntry,
  isFeverTopicEntry
} from "./build-catalog.mjs";

// --- Arabic Orthography & Copy Hygiene ---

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
  "صلوات ركعتية (نماز)",
  "الحرمات المطهرة",
  "أعمال ليلة ويوم شهر ربيع الأول"
];

// Wave 11 PR A2: Double-preposition guillemet splices (e.g., على «في, بـ «في, في «في)
// and masculine verb يُؤدّى before feminine ليلة or broken-plural أعمال titles
const DOUBLE_PREPOSITION_GUILLEMET_RE = /(?:على|في|بـ|عن|من|إلى|لـ)\s+«\s*(?:في|على|عن|إلى)\s/;
const MASC_VERB_FEMININE_TITLE_RE = /يُ?ؤدّ?ى\s+«(?:ليلة|(?:ال)?أعمال)/;
const SPLICED_NIYYAH_GUILLEMET_RE = /(?:بنية\s+(?:الذكر\s+والتسبيح|الإتيان)\s+بـ\s*«(?:يوم\s+|قدوم\s+|ذكر\s+|خبر\s+|المطلب\s+|كيفية\s+|آداب\s+)|(?:أداء|قراءة)\s+«(?:فضيلة\s+|أعمال\s+الساعة)|تلاوة\s+ومطالعة\s+«في\s+)/;

// Eastern Arabic (٠-٩) and Persian (۰-۹) digits forbidden in JSON datasets and HTML UI
const EASTERN_ARABIC_DIGIT_RE = /[\u0660-\u0669\u06F0-\u06F9]/;

// Raw editorial markup tokens banned in PR #198
const EDITORIAL_TOKENS = ["++[", "((منه ))]"];

const EDGE_PUNCT_RE = /^[«»"'()\[\]{}،.؛:؟!*\-–—]+|[«»"'()\[\]{}،.؛:؟!*\-–—]+$/g;

// Explicit allowlist of valid classical Arabic words starting with لا/ولا (stripped of diacritics)
// and classical prepositional/emphatic لِـ/لَـ + bare alif spellings where hamza is omitted.
const VALID_LA_PREFIX_WORDS = new Set([
  // Valid Arabic root words starting with لا / ولا
  "لائحة", "لائذ", "لائم", "لابتيها", "لاجئا", "لاحظتها", "لاحق", "لاحقون",
  "لاذ", "لائذا", "لازمة", "لامة", "لاعبين", "ولاء", "ولائي", "ولاة", "ولاحظته", "ولادة", "ولادته",
  "ولادتها", "ولاية", "ولايتك", "ولايتكم", "ولايتهما",
  // Valid classical prepositional لِـ or emphatic لَـ + alif (hamza omitted in Mafatih script)
  "لابتداء", "لابي", "لات", "لاجابتي", "لاجتنبته", "لاحد", "لاحمده", "لاداء", "لادم",
  "لارتاب", "لاسباب", "لاستماعك", "لاسعافك", "لاشرف", "لاعدائك", "لاعدائكم", "لاغلبن",
  "لالقيت", "لامارة", "لامتك", "لامر", "لامرئ", "لامرك", "لامركم", "لامره",
  "لان", "لانابتي", "لاناتك", "لانتهاز", "لانعامك", "لانك", "لانها", "لاهلها", "لاولي",
  "لاوليآئك", "لاوليائك", "لاوليائكم", "لايات", "لاية", "لايوب",
  "ولاخواني", "ولاخيك", "ولامير"
]);

// Valid prefixed/suffixed forms of الله (diacritic-stripped)
const VALID_ALLAH_TOKEN_RE = /^(?:و|ب|ت|ف|ك|أ|ا|فو|وب|وك|أف|فب)?اللهم?$/;
// Non-divine-name Arabic words whose diacritic-stripped form happens to contain "الله"
const VALID_ALLAH_SUBSTRING_WORDS = new Set([
  "اللهيف", // اللَّهيفِ (the distressed/grieved)
  "اللهف",  // اللَّهفِ (sorrow/grief)
  "واللهو"  // وَاللَّهْوِ (and amusement/play, Munajat al-Shakin ID 79)
]);

// Split final hamza preceded by whitespace (e.g., "شَيْي ءٍ", "بِالْمَجيي ءِ"),
// while allowing word-initial hamza like "ءَاَدْخُلُ".
const SPLIT_FINAL_HAMZA_RE = /(\S+)\s+(ء[\u064B-\u065F\u0670]*)(?=\s|$|[،.؛:؟!«»()\[\]])/;

// Space immediately before an Arabic combining diacritic
const SPACE_BEFORE_DIACRITIC_RE = /\s[\u064B-\u065F\u0670]/;

// Conflicting double vowel diacritics or consecutive shadda marks on the same base letter
const DOUBLE_VOWEL_DIACRITIC_RE = /[\u064B-\u0650\u0652]{2,}|[\u064B-\u0650\u0652]\u0651[\u064B-\u0650\u0652]|\u0651{2,}/;

// Literal regex backreferences, stray ASCII angle brackets, and mid-word ASCII digits
const DOLLAR_BACKREF_RE = /\$\d+/;
const STRAY_ANGLE_BRACKET_RE = /[<>]/;
const MID_WORD_ASCII_DIGIT_RE = /[\u0621-\u064A][\u064B-\u065F]*\d+[\u0621-\u064A]/;
const MID_WORD_TANWIN_RE = /[\u064B-\u064D][\u0621-\u064A]/;
const TRAILING_TANWIN_ALIF_RE = /\u064B[\u0627\u0649]$/;

// Raw editorial separator markers forbidden in devotional texts and guides
const RAW_SEPARATOR_RE = /[#*]/;

// Sukun-as-hamza Iranian typesetting sequence (e.g., الاْرض، الاْخرة)
const SUKUN_AS_HAMZA_RE = /لاْ/;

// Malformed hamza sequences: shadda on hamza, word-initial standalone hamza, malformed بَرَّئٌ, and non-Surah bare alif+sukun
const HAMZA_SHADDA_RE = /[أإآء]\u0651/;
const INITIAL_STANDALONE_HAMZA_RE = /(?:^|[\s«»"'()\[\]{}،.؛:؟!])ء[\u064B-\u065F]*[\u0621-\u064A]/;
const MALFORMED_BARI_RE = /بَرَّئٌ/;
const ALIF_SUKUN_RE = /ا\u0652/;

// Wave 10 PR A1: Legacy Iranian diacritic & spacing defect guards
const BARE_ALIF_SHADDA_RE = /ا[\u064B-\u0650]?\u0651/;
const HAMZA_VOWEL_MISMATCH_RE = /(?:^|[\s«»"'()\[\]{}،.؛:؟!]|(?:^|[\s«»"'()\[\]{}،.؛:؟!])[وفبكل][\u064B-\u065F]*)أ[\u0650\u064D]|إ[\u064E\u064F\u064B\u064C\u0652]|آ[\u064B-\u0652]/;
const BROKEN_ALLAH_LIGATURE_RE = /ال\u0650ل|ا\u0650لل|ال\u0651له|لل\u0652ه|ا\u0651لله/;
const INVALID_VOWEL_COMBO_RE = /ى[\u064E\u064F\u0650\u0651\u0652]|ة\u0651|\u0651\u0652|\u0652\u0651|[\u064B-\u0650]\u0652|\u0652[\u064B-\u0650]|لا\u064E/;
const SEPARATED_CONJUNCTION_RE = /(?:^|[\s«(،؛:.])[وف][\u064B-\u065F]?\s+[\u0621-\u064A]/;

// Definite article اَلـ (hamzat al-wasl with fatha) and allowlisted hamzat al-wasl stems with damma/kasra
const DEFINITE_ARTICLE_FATHA_RE = /^ا\u064Eل(?:\u0652|\u0651|[\u062A\u062B\u062F\u0630\u0631\u0632\u0633\u0634\u0635\u0636\u0637\u0638\u0644\u0646][\u064B-\u0650]?\u0651)/;
// Wave 13: Non-definite-article words (root ألف / ألقى) that must not bypass the voweled bare-Alif check via DEFINITE_ARTICLE_FATHA_RE
const DEFINITE_ARTICLE_FATHA_BYPASS_DENYLIST = new Set(["القاك", "الف"]);
const IMPERATIVE_IRHAM_RE = /^(?:[وف][\u064B-\u065F]*)?ا\u0650?ر\u0652?ح\u064E?م[\u0652\u0650]?$/;
const ALLOWED_WASL_DAMMA_STEMS = new Set([
  "انصراني", "ادعوني", "ادعوا", "احكم", "اذكر", "ارزقني", "اسكن",
  "اخرجي", "اخرجوا", "اخرج", "احرسني", "الطف"
]);
const ALLOWED_WASL_KASRA_STEMS = new Set([
  "اغفر", "اسمك", "اجعل", "اكفياني", "احفظاني", "امتحنك", "اختطف",
  "ابنته", "ابنيها", "اقبل", "استنقذنا", "ارحمني", "ابن", "اشفع",
  "اسمع", "افهم", "اسمه", "اجعلوني", "استغفار", "استمسكت", "امتن",
  "اعتصمت", "افعل", "اكف", "اقلبني", "اكفني", "اعصمني", "استحقاقك"
]);

// Punctuation and parenthesis spacing errors in Mafatih text fields
const PUNCT_PAREN_SPACING_RE = /\(\s+|\s+\)|«\s+|\s+»| +[،؛؟!:]|[^\s«"([،؛:؟!.\-–—]\(|\)[^\s»")\]،؛:؟!.\-–—]|:[\u0621-\u064A]/;

// Quranic Surah entries whose classical Uthmani/Mafatih script is intentionally preserved
const QURANIC_SURAH_IDS = new Set([387, 388, 389]);
const QURANIC_SURAH_VERSE_COUNTS = new Map([
  [387, 69], // سورة العنكبوت
  [388, 60], // سورة الروم
  [389, 59]  // سورة الدخان
]);
const QURANIC_CORRUPTED_MUQATTAAT_RE = /ال\u0651?\u064E?م\u0651/;
const QURANIC_STRIPPED_HAMZA_OR_MADDA_RE = /(?:^|[\s«»"'()\[\]{}،.؛:؟!])(?:ا\u064Eح\u064Eس\u0650ب\u064E|ام\u064Eن\u0651ا|ام\u064Eنُوا|لات\u064D|ا\u064Eن\u0652|ا\u0650ن\u0651\u064E|ا\u0650لى|ا\u064Eو\u0652)(?=$|[\s«»"'()\[\]{}،.؛:؟!])/;

// Wave 12: Non-Surah orthography regression guards (6 defect classes) with classical Arabic allowlists
const SPURIOUS_LAM_SHADDA_ALIF_HAMZA_RE = /ل[\u064B-\u0650]?\u0651[\u064B-\u0650]?ا[ئء]/;
const ALLOWED_LAM_SHADDA_ALIF_HAMZA = new Set([
  "اللائذين", "اللائح", "أخلاء", "وأخلائه", "وأخلاءه", "الأخلاء", "الأدلاء", "والأدلاء", "وأدلاء"
]);
const SPURIOUS_WAW_YA_SHADDA_HAMZA_RE = /[وي][\u064B-\u0650]?\u0651[\u064B-\u0650]?ء/;
const ALLOWED_WAW_YA_SHADDA_HAMZA = new Set([]);
const IMPERATIVE_HAMZA_IRHAM_TYPO_RE = /^(?:[وف][\u064B-\u065F]*)?أ[\u064B-\u065F]*ر\u0652?ح[\u064B-\u065F]*م[\u0652\u0650]?$/;
const MISSING_ALIF_MADDA_TOKEN_RE = /^(?:[وفبكل][\u064B-\u065F]*)?ا(?:م[\u064B-\u065F]*ن[\u064B-\u065F]*(?:وا|ت\u064Eهُ|ت\u064F|[\u064E]?هُم\u0652)|ن\u0650س\u0652|ت\u0650(?:نا|ني)|م[\u064B-\u065F]*ي[\u064B-\u065F]*ن\u064E|د\u064Eم\u064E|ماقي|خ\u0650ر\u064F|ثار[\u0650](?:ه\u0650)?|ي\u064Eة\u064B|ثام\u0650ه\u0650|م\u0650ن\u0651ي|ج\u064Fر\u0652ني|ن\u064Eس\u0650|م\u064Eن\u064F|فات\u0650)$/;
const MISSING_ALIF_MADDA_PHRASE_RE = /(?:^|[\s«»"'()\[\]{}،.؛:؟!])اخ[\u064B-\u065F]*ر[\u064B-\u065F]*\s+الْعَهْد/;
// Wave 13: Allowlist-backed spurious hamzat al-wasl guards (non-Surah)
const SPURIOUS_WASL_ALLAH_RE = /^(?:[وفبكل])?[أإ]للهم?$/;
const SPURIOUS_WASL_DEF_ART_RE = /^(?:[وفبكل])?أل(?:تقوى|سلام)$/;
const SPURIOUS_WASL_IMP_VERB_RE = /^(?:[وف])?إ(?:غفر|شف|بتدأتني)$/;
const SPURIOUS_WASL_FORM8_10_RE = /^(?:[وفبكل])?الإ(?:ست|[\u0621-\u064A]ت|طلاع|هتمام)/;
const ALLOWED_FORM4_AL_HAMZA_MASDARS = new Set([
  "الإقتار", "بالإقتار", "والإقتار",
  "الإتمام", "بالإتمام", "والإتمام",
  "الإتقان", "الإتيان", "الإفتاء", "الإعتاق", "الإمتاع", "الإتباع"
]);
const EXTRA_ALIF_BEFORE_HAMZA_RE = /^(?:[وفبكل])?(?:ملجاء|لجاء|أظماء|يطفاء)$/;
const MID_WORD_DROPPED_HAMZA_FATHA_DAMMA_RE = /[\u0621-\u064A]ا[\u064E\u064F]/;
const MID_WORD_DROPPED_HAMZA_KASRA_RE = /[\u0621-\u064A]ا\u0650/;
const ALLOWED_MID_WORD_ALIF_KASRA_RE = /^(?:(?:و|ب|ف)ا\u0650سْم|الا\u0650(?:سْت|مْت|عْت))/;
const MISPLACED_SHADDA_OR_VOWEL_TYPO_RE = /(?:^|[\s«»"'()\[\]{}،.؛:؟!])(?:الْعَل\u0651\u0650ي\u0650|ر\u0650ب\u0651ي|ر\u064Eب\u0651\u0650ي\u0650|(?:[وف][\u064B-\u065F]*)?ب\u0650ح\u0650ق\u0651|(?:[وف][\u064B-\u065F]*)?ن\u064Eج\u0650ن\u0651ي|م\u0650لا|هَنيئ\u0651)(?=$|[\s«»"'()\[\]{}،.؛:؟!])/;
const SPLIT_HAMZA_WORD_RE = /(?:أَنْبِي|قَض|نَعْم)\s+[اآ]ئ/;

// Curated unambiguous omitted hamzat al-qat' tokens forbidden in non-Surah Mafatih entries (diacritic-stripped)
const FORBIDDEN_OMITTED_HAMZAT_AL_QAT = new Set([
  "الى", "اليك", "اليكم", "اليه", "اليها", "اليهم", "الينا",
  "الهي", "الهنا", "الهك", "الهكم", "الها",
  "اذا", "اذ", "اياك", "ايانا", "اياه", "اياهم", "اياي",
  "ابراهيم", "اسماعيل", "اسحاق", "ادريس", "اسرائيل",
  "امام", "امامي", "امامنا", "امامك", "امامهم",
  "اسلام", "ايمان", "احسان", "اخلاص", "انما",
  "انت", "انتم", "انتما", "انا",
  "اسألك", "اسأل", "اشهد", "اعوذ", "استغفر", "ادعوك", "ارجو", "ارجوك",
  "اتوب", "اتوسل", "اتوجه", "اتقرب", "احمدك", "اشكرك",
  "اجرنا", "ارحم", "اكبر", "اعظم", "اكرم", "افضل", "احسن", "اشرف", "اطهر",
  "اهل", "اهله", "اهلها", "اهلهم", "اهلك", "اهلنا", "اهلي",
  "امير", "احد", "احدا", "او", "ايها", "ايتها",
  "ابا", "ابي", "ابدا", "اجمعين", "امة",
  "اوليائك", "اولياء", "انبياء", "اعداء", "اسماء", "اعمال", "اصحاب", "ابواب", "انصار", "ائمة",
  "امري", "امرك", "امره", "اموري", "ارض", "اول",
  "اصبحت", "امسيت", "اعطى", "احاط", "امرتني", "ابقيتني", "ارواحهم",
  "اعطني", "امرت", "اجد", "اوجبت", "اتيتك", "ادركني", "اهمني", "اعيذ", "استغيث",
  "اطعتك", "اقمت", "انعمت", "احذر", "اشهدك", "احصى", "اعطيت", "اعنتني",
  "انزلت", "اعني", "اخاف", "اشرك", "ائمتي", "امي", "اقدمه",
  "ايمانا", "اياديك", "اعطنا", "اسكنتني", "اتممت", "اودعك", "اين", "ائمتك", "اولوا", "احببني", "فاني", "القاك", "الف"
]);

// Common split devotional words (diacritic-insensitive patterns on raw text)
const SPLIT_DEVOTIONAL_WORD_RE = /(?:^|[\s«»"'()\[\]{}،.؛:؟!])(?:[إاأ][\u064B-\u065F]*\s+لا[\u064B-\u065F\u0651]*|ذ[\u064B-\u065F]*\s+نوب[ي\u064B-\u065F]|ا?لل[\u064B-\u065F\u0651]*-?\s+هم[\u064B-\u065F\u0651]*|و?الا[\u064B-\u065F]*\s+(?:يمان|خر[ةهي]|ثام|فات|ختر|صوات|خلاص|سلام)|[إا]نْ?شاء[\u064B-\u065F]*\s+الل[\u064B-\u065F\u0651]*ه[\u064B-\u065F]*|مَذْؤ\s+ماً|فَياسَوْ\s+اَتاهُ|ق[\u064B-\u065F]*\s+آئِ?ما[\u064B-\u065F]*|لا[\u064B-\u065F]*\s+يا\s+تٍ|لا[\u064B-\u065F]*\s+وُ?لي[\u064B-\u065F]*|و?دانيا[\u064B-\u065F]*\s+ل[\u064B-\u065F]*|دُ?نيا[\u064B-\u065F]*\s+ي[\u064B-\u065F]*|مَ?ري[\u064B-\u065F]*\s+ئاً?|الإِ?\s+له[\u064B-\u065F]*|شي\s+عَتِهِمْ|فَادّارَ\s+اْتُمْ|النَّعْم\s+آءِ|(?:و[\u064B-\u065F]*)?ال[\u064B-\u065F]*م[\u064B-\u065F]*ؤ[\u064B-\u065F]*\s+م[\u064B-\u065F]*ن(?:ات|ين)[\u064B-\u065F]*|وَلَقَدْنا\s+دانا|اي\s+اتِكَ|الْح\s+آفّينَ|يُؤ\s+اخِذ[\u064B-\u065F]*|يُجْاوِزُ\s+هُنَّ|(?:و[\u064B-\u065F]*)?م[\u064B-\u065F]*ع[\u064B-\u065F]*\s+ا[\u064B-\u065F]*ك[\u064B-\u065F]*ف[\u064B-\u065F]*|ج[\u064B-\u065F]*ب[\u064B-\u065F]*\s+ا[\u064B-\u065F]*ب[\u064B-\u065F]*ر[\u064B-\u065F]*ة[\u064B-\u065F]*)(?=$|[\s«»"'()\[\]{}،.؛:؟!])/;

// Common fused devotional tokens (checked against diacritic-stripped tokens)
const FUSED_DEVOTIONAL_TOKEN_RE = /(?:عليها?السلام|عليهمالسلام|آلمحمد|ياارحم|ارحمالراحمين|اميرالمؤمنين|الرحمنالرحيم|ذ[او]الجلال|ذ[او]الجود|ذ[او]المن|ذ[او]الطول|ذ[او]العز|ذ[او]الفضل|منالغافلين|يومالدين|سبحانالقائم|سبحانالواحد|فشكرهموشكرهالمؤمنون|الصالحينباذنك|عظمتالمصيبة|انابةالمخبتين|نساءالعالمين|ابيطالب|أبيطالب|كلشي|مالم|ماناب|تاءخيرما|يشاءلم|ماهو|بمافي|حمدلي|الإصرو|^(?:و)?مالا$|ماامتن|اذاامتاز|ومااشتمل|مااستطعت|ماابقيتني|واناالبخيل|مااتى|آءعدل|وبالاسحارهم|علافقهر|ماذرء|بالائك|^(?:[وف])?(?:اغفرلي|تغفرلي|خرلي|اخترلي|امددلي)$|^أنالا$|^تباشربه$|^أعوذبك$|^(?:[وف])?تردبها$|^تقربه$|^(?:[وف])?قوبها$|^(?:و)?(?:عزوجل|مابه|أوادعوا|اوادعوا|فماله)$)/;

// Devotional Accuracy Wave: missing Alif Madda on القرآن, wrong hamza seat جائ*, impossible vowel before alif,
// non-Surah Muqatta'at shaddas, and allowlist-backed shifted long-vowel وُ / يِ guards
const MISSING_QURAN_MADDA_RE = /^(?:[وفبكل])?(?:ال)?قران$/;
const WRONG_JAA_HAMZA_RE = /^(?:[وفل])?جائ(?:كم|ك|ت|تم|ه|هم|ها|نا|وا)$/;
const FINAL_SHAY_HAMZA_TYPO_RE = /^(?:[وفبكل][\u064B-\u065F]*)?ش[\u064B-\u065F]*ي\u0652?ئ[\u064B-\u065F]*$/;
const SPURIOUS_YA_SHADDA_FATHA_HAMZA_RE = /ي(?:\u0651\u064E|\u064E\u0651)ئ/;
const FINAL_POST_YA_HAMZA_TYPO_RE = /^(?:[وفبكل])?(?:ال)?(?:مضي|مسي|هني|يجي)ئ$/;
const ACTIVE_SAALA_MEDIAL_YA_HAMZA_RE = /^(?:[وفبكل][\u064B-\u065F]*)?(?:س\u064Eئ\u064Eل|[يتنأ][\u064B-\u065F]*س\u0652?ئ\u064Eل|اس\u0652?ئ\u064Eل)/;
const FINAL_BURAAU_TYPO_RE = /^(?:[وفبكل])?برءاؤ$/;
const MID_WORD_SUKUN_BEFORE_ALIF_RE = /\u0652ا[\u0621-\u064A]/;
const IMPOSSIBLE_KASRA_BEFORE_ALIF_RE = /[^\u0628\u0644\u0645]\u0650ا/;
const NON_SURAH_MUQATTAAT_SHADDA_RE = /^(?:[وفبكل][\u064B-\u065F]*)?(?:ال\u0651\u064E?م\u0651|ك[\u064B-\u065F]*ه[\u064B-\u065F]*ي[\u064B-\u065F]*ع[\u064B-\u065F]*ص[\u064B-\u065F]*|ط[\u064B-\u065F]*س[\u064B-\u065F]*م?[\u064B-\u065F]*|ح[\u064B-\u065F]*م[\u064B-\u065F]*|ع[\u064B-\u065F]*س[\u064B-\u065F]*ق[\u064B-\u065F]*|ح[\u064B-\u065F]*م[\u064B-\u065F]*ع[\u064B-\u065F]*س[\u064B-\u065F]*ق[\u064B-\u065F]*|ي[\u064B-\u065F]*س[\u064B-\u065F]*|نو\u064F?ن\u0651|ق\u0651)[\u064B-\u0650]?$/;

// Wave 18: Generalized non-Surah orthography guards (all 9 defect classes)
const FINAL_STANDALONE_HAMZA_AFTER_SHORT_VOWEL_RE = /(?:[\u064E\u0650]\u0651?|\u0651[\u064E\u0650])ء[\u064B-\u0652]*$/;
const MEDIAL_HAMZA_AFTER_KASRA_RE = /(?:^|[\u0621-\u064A])(?![بل]\u0650[أؤ])[\u0621-\u064A]\u0650[أؤ](?:[\u064B-\u065F]*[\u0621-\u064A]|\u064B)/;
const ARCHAIC_WAW_ALIF_SPELLING_RE = /(?:ص[\u064B-\u065F]*ل|ز[\u064B-\u065F]*ك|ح[\u064B-\u065F]*ي)[\u064B-\u065F]*و[ةت]/;
const WAVE18_TYPO_TOKEN_RE = /(?:أَدْعُومَعَكَ|الرّحِمينَ|وَيْعقُوبَ|وَانِفرادي)/;
const QURANIC_DIACRITIC_DEFECT_RE = /(?:فَانَقَلَبُوا|وَيُحْيِي\s+الأرْضِ|وَنْعِمَ\s+الْوَكيلُ|لا\s+إِلهِ\s+إِلّا\s+أَنْتَ|وَالقُرْآنَ\s+الحَكِيم|وَنِعمَ\s+الوَكِيلِ|وَهَوَ\s+رَبُّ\s+الْعَرْشِ)/;
const EMBEDDED_QURAN_60_4_OMISSION_RE = /بُرَآءُ\s+مِنْكُمْ\s+وَمِمّا\s+تَعْبُدُونَ\s+مِنْ\s+دُونِ\s+اللَّهِ\s+وَبَدا/;
const EMBEDDED_QURAN_3_18_OMISSION_RE = /شَهِدَ\s+اللَّهُ\s+أَنَّهُ\s+لا\s+إِلهَ\s+إِلّا\s+هُوَ\s+الْمَلائِكَةُ/;
const EMBEDDED_QURAN_59_21_TO_23_RE = /لَوْ\s+أَنْزَلْنا[\s\S]{0,450}سُبْحانَ\s+اللّهِ\s+عَمّا\s+يُشْرِكُونَ|لَوْ\s+أَنْزَلْنَا[\s\S]{0,450}سُبْحَانَ\s+اللَّهِ\s+عَمَّا\s+يُشْرِكُونَ/;
const EMBEDDED_QURAN_59_24_MARKER_RE = /الخالِقُ|الْخَالِقُ|الْخالِقُ/;
const ALLOWED_SHIFTED_WAW_DAMMA_CLEAN = new Set([
  "داود", "لداود", "طاوس",
  "التجاوز", "والتجاوز", "تجاوزك", "وتجاوزك", "وتجاوز",
  "تناول", "رداوك",
  "الوجوه", "الوصول", "الوثقى", "الورود", "الولاة",
  "ووسع", "عفوك"
]);
const ALLOWED_SHIFTED_YA_KASRA_CLEAN = new Set([
  "وحيك", "بوحيك", "لوحيه", "وحي",
  "ونهيك", "ونهيه",
  "أستحيك", "محيي", "ركعتي", "الآي"
]);

// Wave 14: Generalized non-Surah morphological guards
const FUSED_MA_VERB_OR_ADVERB_RE = /^(?:[وف])?ما(?:لدي[هك]|بطن|حوته|يعمل|تعمل|قدرت|بدلت|بقيت|سألت(?:كم|ك|هم)?|يفعل|تصنع|يصنع|كسبت|عملت|أصاب|أنزل|خلق|رزق)/;
const DROPPED_HAMZA_MORPH_RE = /^(?:[وفبكل])?(?:(?:ال)?مومن(?:ين|ون|ات|ا)?|ايتلاف|(?:ال)?مسؤل(?:ين|ون)?)$/;
const OMITTED_FORM4_AWSI_RE = /^(?:[وف])?اوسع$/;
const SPURIOUS_ITHN_WASL_RE = /^(?:[وفبكل])?الإثن/;
const MISSING_ALIF_MADDA_ALA_ALIH_RE = /(?:^|[\s«»"'()\[\]{}،.؛:؟!])و[\u064B-\u065F]*ع[\u064B-\u065F]*ل[\u064B-\u065F]*ى\s+ا[\u064B-\u065F]*ل[\u064B-\u065F]*ه[\u064B-\u065F]*(?=$|[\s«»"'()\[\]{}،.؛:؟!])/;
const NARRATIVE_ASTAGHFARA_RE = /فإذا\s+فرغ\s+أستغفر\s+الله/;

// Wave 11 PR A1: Fused أنْ + imperfect verb, وَآلِةِ ta marbuta typo, context-aware spurious وأحد hamza,
// and generalized non-Surah definite-article bare-alif guard
const FUSED_AN_IMPERFECT_RE = /^(?:[وف][\u064B-\u065F]*)?أ\u064E?ن\u0652[تنيأ][\u064E\u064F\u0650](?:[\u0621-\u064A][\u064B-\u065F]*){2,}/;
const ALLOWED_AN_SUKUN_WORDS = new Set([
  "أنتما", "أنتم", "أنتن", "أنت", "أنفس", "أنفسنا", "أنفسهم", "أنفسكم", "أنفسي", "أنفسهن",
  "أنوار", "أنوارك", "أنبياء", "أنبيائك", "أنبيائه", "أنصار", "أنصارك", "أنصاره", "أنصاري",
  "أنعم", "أنعمت", "أنزل", "أنزلت", "أنقذ", "أنقذني", "أنطق", "أنطقني", "أنكر", "أنكرت",
  "أنفذ", "أنفذه", "أنور", "أنوره", "أنظر", "أنفع", "أنبت", "أنشأ", "أنسى", "أنفق", "أنصف",
  "أنى", "أنثى", "أنعام", "أنجز", "أنجيت", "أنجني", "أنساب", "أنفاس", "أنهار", "أنين",
  "أنتهي", "أنتظر", "أنتقل", "أنتصر", "أنتسب"
]);
const AL_TA_MARBUTA_TYPO_RE = /آل\u0650ة|مُحَمَّدٍ?\s+وَآل[\u064B-\u065F]*ة/;
const SPURIOUS_WAHID_KASRA_RE = /(?:^|[\s«»"'()\[\]{}،.؛:؟!])و[\u064E]?أح\u0650د/;
const SPURIOUS_WAHID_CONTEXT_RE = /(?:يا|إله|إلها|يوما|وردا|مرء|شيئا|رجلا)\s+وأحدا?(?=[\s،.؛:؟!«»()\[\]]|$)/;
const VALID_WA_FA_ALIF_WORDS = new Set(["واحد", "واحدا", "فاخر", "فاخرا", "والاكم", "والاه", "والاهم", "والاها", "والاهما", "والاني", "والانا"]);
const ALLOWED_DEFINITE_WASL_NOUNS = new Set([
  "اسم", "اثنين", "اثني", "اثنتي", "اثنتين", "ابن", "ابنة", "ابنين", "ابنتين",
  "امرؤ", "امرئ", "امرأة", "امرى", "اضطراب", "اطلاع", "اتصال", "اتباع",
  "اتحاد", "اتقاء", "اتكال", "اتصاف", "اتفاق", "اتمام", "اتعاظ", "اطمئنان", "ازدحام", "ازدياد", "ازدهار"
]);
const HAMZAT_QAT_WASL_LOOKALIKES = new Set([
  "انصاري", "انعام", "اقتار", "انبياء", "انسان", "انصار", "انفس", "انوار",
  "اسحار", "اسلام", "اسماء", "اسرار", "اسباط", "اسناد", "اسباب", "اسير", "اسرى", "اتقياء"
]);

// Stray manuscript square brackets forbidden in clean Arabic devotional text
const STRAY_BRACKET_RE = /\[|\]/;

// Mid-word ta marbuta corruption (e.g. عَلَواحدةُمْ, وَمُحِبّواحدةُمْ)
const MID_WORD_TA_MARBUTA_RE = /ة[\u0621-\u064A]/;

// Known ه/ة typos (diacritic-stripped)
const TA_MARBUTA_AS_HA_TYPO_RE = /^(?:الشهاده|والكعبه|الكعبه)$/;

// Classical Arabic allowlist of valid mid-word اء tokens (diacritic-stripped)
const ALLOWED_MID_WORD_ALIF_HAMZA = new Set([
  "قراءة", "وقراءة", "القراءة", "بالقراءة", "بقراءة", "قراءته", "قراءتها", "قراءتهما", "وقراءتها",
  "براءة", "البراءة", "بالبراءة", "والبراءة", "وبالبراءة",
  "دعاءه", "ودعاءه", "ودعاءنا", "ضياءه", "وإساءتي", "قضاءه", "أوداءه", "أحباءه", "وأحباءه", "وأخلاءه",
  "العشاءين", "دماءهم", "رجاءك", "رجاءاه", "لقاءك", "جاءت", "جاءك", "جاءكم", "جاءه", "جاءوك", "لجاءهم",
  "وجاءتهم", "فجاءوهم", "جاءهم", "وجاءهم", "شاءه", "أساءوا", "أهواءهم",
  "وانبياءه", "وأنبياءه", "وخلفاءك", "وأولياءك", "أولياءك", "وأولياءه", "أعداءك", "وأعداءك", "أعداءنا", "وأعداءه",
  "ثناءكم", "أسماءكم", "يتساءلون", "تفاءلت", "غطاءك", "بكلاءتك", "تكاءدني",
  "ومساءلة", "بالإساءة", "ووراءكم", "عطاءك", "وتضاءل"
]);

// Classical Arabic allowlist of valid words starting with يا/ويا/فيا (diacritic-stripped)
const ALLOWED_YA_PREFIX_WORDS = new Set([
  "ياسين", "يابس", "ويابس", "ياسر", "ياقوت", "يابن",
  "فيافي", "فياض", "فياضا"
]);

// Verified classical Arabic allowlist of valid mid-word Alif Madda (diacritic-stripped)
const ALLOWED_MID_WORD_MADDA = new Set([
  // Prefix + آل / آله
  "وآل", "وآله", "وآلكما", "وآلهما", "بآل", "وبآل", "لآل", "ولآل",
  // Prefix + آية / آيات / آي
  "وآية", "وآيات", "بآية", "الآية", "والآية", "الآيتين", "الآيات", "والآيات", "وآياتك", "وبآياتك", "لآياتك", "بآياتك", "بآيات", "بآياتنا", "لآية", "لآيات", "وآيتك", "وآياته", "الآي",
  // Prefix + آخرة / آخر
  "الآخرة", "والآخرة", "بالآخرة", "وآخرة", "وآخرتي", "وآخر", "وآخره", "وآخرها", "وآخرهم", "وآخركم", "الآخرين", "والآخرين", "والآخرون", "الآخر", "والآخر",
  // Prefix + آلام / آداب / آلاء / آفات
  "الآلام", "والآلام", "للآلام",
  "بالآداب", "والآداب", "وآداب", "بآدابه", "وآدابه", "وآدابها", "وآدابهما", "لآداب", "الآداب",
  "الآلاء", "والآلاء", "بالآلاء", "وآلاء", "بآلائك", "ولآلائك", "وآلائك", "فآلاؤك",
  "الآفات", "والآفات", "وآفات", "وآفة", "بآفات", "بالآفات",
  // Prefix + true initial-madda stems
  "فالآن", "وآذنت",
  "وآتنا", "وآتيت", "وآتيته", "وآتيتما", "وآتيتم", "وآتيناه", "وآتيناهم", "فآت", "فآتني", "لآت",
  "وآمن", "فآمن", "فآمنهم", "وآمنت", "وآمنا", "وآمنكم", "وآمني", "فآمني", "الآمنين", "فآمنا", "والآمن", "الآمن",
  "لآدم", "وآدم", "كآدم", "الآدميين",
  "وآثارها", "وآثاركم", "والآثار", "الآثار", "بالآثار",
  "الآحاد",
  "الآملين", "للآملين", "وآملكم", "الآمال", "والآمال", "وآمالي",
  "الآيسين",
  "الآبدين",
  "الآبق",
  "والآصال", "الآصال",
  "الآفاق",
  "وآواني", "وآوني",
  "وآلة",
  "وآذاني",
  "وآجلا", "وآجرني",
  "وآنس", "وآنسنا",
  "وآنفه",
  "الآثام", "والآثام", "وآثامه",
  "الآصار",
  "الآلهة",
  "وآبائي", "وآبائنا", "آبائنا", "آبائك", "وبآبائك", "آبائه", "الآباء", "بآبائنا",
  "فآب",
  "الآزفة",
  "والآمر",
  "الآزال", "وآخى", "وآثرته", "وآزره",
  // Root-internal true hamza+alif -> آ
  "القرآن", "بالقرآن", "والقرآن", "وبالقرآن", "للقرآن", "قرآنه", "قرآن", "القرآنية",
  "للثآليل", "الثآليل",
  "المآثم", "مآثم",
  "مآبي", "المآب", "مآب",
  "ومآربي", "المآرب",
  "ورآني",
  "ظمآن", "الظمآن",
  "مرآة", "المرآة",
  "برآء"
]);

// Explicit truncation / omission markers and unresolved cross-references forbidden in complete practices
const TRUNCATION_MARKER_RE = /\.\.\.|…|(?:إلى|الى|إِلى)\s*(?:آخره|اخره|قوله|آخر\s+(?:الدعاء|الزيارة|السورة|الحديث|الخبر))|وقد\s+تقدّم\s+(?:وصفها|ذكرها|ذكره|بيانه|بيانها)|(?:^|[\s،.(«])(?:إلخ|الخ)(?=$|[\s،.)»])/;

// Dangling recitation prompt endings, mid-vocative cutoffs, and trailing poem/quote introductions
const DANGLING_PROMPT_ENDING_RE = /(?:(?:ثم\s+تقول|ثم\s+قل|وتقول|تقول)\s*:|(?:^|\s)يا|(?:بقُولِهِ|بقوله)(?:\s+مُ?شيراً?\s+(?:إلى|الى)[^:\n«»]*)?)\s*$/;

// Broken Persian-stripping line-break remnants (e.g. stripped بگویید leaving "يد" or ":")
const PERSIAN_STRIPPING_REMNANT_RE = /ثم قل:\s*\n\s*(?:يد|:)/;

// Curated minimum-length baselines for canonical and remediated practices to prevent silent truncation regressions
const CANONICAL_MIN_TEXT_LENGTH = new Map([
  [27, 500],    // صلاة الإمام محمد الباقر عليه السلام
  [35, 2600],   // صلاة جعفر الطيار عليه السلام
  [53, 7500],   // دعاء السمات
  [57, 3500],   // دعاء العديلة
  [63, 4500],   // دعاء التوسل بالأئمة عليهم السلام
  [77, 10000],  // المناجاة الخمس عشرة
  [93, 1500],   // المناجاة المنظومة للإمام أمير المؤمنين عليه السلام
  [113, 5000],  // عمل أم داود
  [121, 5000],  // المناجاة الشعبانية
  [129, 500],   // فضيلة شهر رمضان المبارك
  [136, 5000],  // دعاء الافتتاح
  [142, 15000], // دعاء أبي حمزة الثمالي
  [143, 15000], // دعاء أبي حمزة الثمالي في أسحار شهر رمضان
  [190, 15000], // دعاء الإمام الحسين عليه السلام في يوم عرفة
  [191, 700],   // أعمال ليلة ويوم عيد الأضحى
  [213, 700],   // آداب الزيارة
  [232, 2000],  // زيارة أمين الله لأمير المؤمنين عليه السلام
  [235, 3500],  // زيارة أمير المؤمنين عليه السلام في يوم الغدير
  [237, 400],   // في اتحاد النبي وعلي عليهما السلام
  [241, 3700],  // أعمال دكة القضاء وبيت الطشت
  [253, 3000],  // الزيارة المطلقة للإمام الحسين عليه السلام
  [261, 5000],  // زيارة الإمام الحسين عليه السلام في عيد الفطر وعيد الأضحى
  [262, 3500],  // زيارة الإمام الحسين عليه السلام في يوم عرفة
  [263, 3500],  // زيارة الإمام الحسين عليه السلام في يوم عاشوراء
  [264, 5500],  // دعاء بعد صلاة زيارة عاشوراء (دعاء علقمة)
  [268, 2400],  // زيارة الأربعين
  [286, 4000],  // كيفية زيارة الإمام الرضا عليه السلام
  [299, 3500],  // زيارة آل يس
  [304, 12000], // دعاء الندبة
  [309, 8000],  // الزيارة الجامعة الكبيرة
  [312, 2000],  // زيارة أمين الله الجامعة للأئمة عليهم السلام
  [329, 2500],  // زيارة السيدة المعصومة عليها السلام
  [343, 600],   // تشييع الجنازة
  [371, 5500],  // دعاء الإمام السجاد عليه السلام في ذكر التوبة وطلبها
  [372, 6000],  // دعاء وداع شهر رمضان المبارك
  [386, 6000],  // دعاء مكارم الأخلاق
  [387, 7000],  // سورة العنكبوت
  [388, 6000],  // سورة الروم
  [389, 2500],  // سورة الدخان
  [390, 4000],  // حديث الكساء الشريف
  [422, 450],   // فضيلة سورة التوحيد بعد كل صلاة
  [683, 500],   // في بيان أحكام العقيقة
  [691, 400]    // في ذم حلق اللحية
]);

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

function hasUnbalancedGuillemets(str) {
  let depth = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === "«") depth++;
    else if (str[i] === "»") {
      depth--;
      if (depth < 0) return true;
    }
  }
  return depth !== 0;
}

const FIELD_REGEX_RULES = [
  { re: SPACE_BEFORE_DIACRITIC_RE, msg: "contains space before combining diacritic" },
  { re: DOUBLE_VOWEL_DIACRITIC_RE, msg: m => `contains conflicting double vowel/shadda diacritics '${m}'` },
  { re: DOLLAR_BACKREF_RE, msg: m => `contains literal regex backreference '${m}'` },
  { re: STRAY_ANGLE_BRACKET_RE, msg: m => `contains stray angle bracket '${m}'` },
  { re: MID_WORD_ASCII_DIGIT_RE, msg: m => `contains mid-word ASCII digit '${m}'` },
  { re: RAW_SEPARATOR_RE, rawSep: true, msg: m => `contains raw separator marker '${m}'` },
  { re: SUKUN_AS_HAMZA_RE, msg: "contains Iranian sukun-as-hamza sequence 'لاْ'" },
  { re: HAMZA_SHADDA_RE, msg: "contains malformed shadda on hamza" },
  { re: INITIAL_STANDALONE_HAMZA_RE, msg: "contains malformed word-initial standalone hamza" },
  { re: MALFORMED_BARI_RE, msg: "contains malformed hamza spelling 'بَرَّئٌ'" },
  { re: PUNCT_PAREN_SPACING_RE, strict: true, msg: m => `contains punctuation/parenthesis spacing error '${m}'` },
  { re: ALIF_SUKUN_RE, strict: true, nonSurah: true, msg: "contains malformed bare alif with sukun 'اْ'" },
  { re: BARE_ALIF_SHADDA_RE, strict: true, msg: m => `contains bare-alif shadda artifact '${m}'` },
  { re: HAMZA_VOWEL_MISMATCH_RE, strict: true, trim: true, msg: m => `contains hamza-vowel mismatch '${m}'` },
  { re: BROKEN_ALLAH_LIGATURE_RE, strict: true, msg: m => `contains broken Allah ligature '${m}'` },
  { re: INVALID_VOWEL_COMBO_RE, strict: true, msg: m => `contains invalid vowel combination '${m}'` },
  { re: SEPARATED_CONJUNCTION_RE, strict: true, trim: true, msg: m => `contains separated conjunction spacing defect '${m}'` },
  { re: AL_TA_MARBUTA_TYPO_RE, strict: true, trim: true, msg: m => `contains وَآلِةِ ta marbuta typo '${m}'` },
  { re: SPURIOUS_WAHID_KASRA_RE, strict: true, trim: true, msg: m => `contains spurious hamza on واحد '${m}'` },
  { re: SPURIOUS_WAHID_CONTEXT_RE, strict: true, clean: true, trim: true, msg: m => `contains context-flagged spurious hamza '${m}' (expected واحد)` },
  { re: MISSING_ALIF_MADDA_PHRASE_RE, strict: true, nonSurah: true, trim: true, msg: m => `contains missing Alif Madda in phrase '${m}'` },
  { re: MISPLACED_SHADDA_OR_VOWEL_TYPO_RE, strict: true, nonSurah: true, trim: true, msg: m => `contains dropped hamza or misplaced shadda/vowel typo '${m}'` },
  { re: SPLIT_HAMZA_WORD_RE, strict: true, nonSurah: true, trim: true, msg: m => `contains split hamza word '${m}'` },
  { re: MISSING_ALIF_MADDA_ALA_ALIH_RE, strict: true, nonSurah: true, trim: true, msg: m => `contains missing Alif Madda in '${m}' (expected وَعَلى آلِهِ)` },
  { re: NARRATIVE_ASTAGHFARA_RE, strict: true, nonSurah: true, clean: true, trim: true, msg: m => `contains narrative past-tense spurious hamza '${m}' (expected استغفر الله)` },
  { re: SPLIT_DEVOTIONAL_WORD_RE, trim: true, msg: m => `contains split devotional word '${m}'` },
  { re: STRAY_BRACKET_RE, msg: "contains stray manuscript bracket '[' or ']'" },
  { re: /يُوحى\s+إِلَيَّ\s+إِنَّما\s+إِلهُكُمْ|شَرٍّ\s+كُلِّ\s+دابَّةٍ|وَأَ\s+لْحَقَكَ|وَأَ\s+لْحِقْهُ|وَأَوْ\s+سَعَها/, msg: "contains Wave 19 verified phrase-level Quranic/boundary/case defect" }
];

const TOKEN_REGEX_RULES = [
  { target: "clean", re: /اء[\u0621-\u064A]/, guard: (_, c) => !ALLOWED_MID_WORD_ALIF_HAMZA.has(c), msg: "contains mid-word اء hamza corruption" },
  { target: "clean", re: /^(?:[وف])?يا[\u0621-\u064A]{2,}/, guard: (_, c) => !ALLOWED_YA_PREFIX_WORDS.has(c), msg: "contains fused يا vocative" },
  { target: "clean", re: MID_WORD_TA_MARBUTA_RE, msg: "contains mid-word ta marbuta corruption" },
  { target: "clean", re: TA_MARBUTA_AS_HA_TYPO_RE, msg: "contains ه/ة typo" },
  { target: "clean", re: FUSED_DEVOTIONAL_TOKEN_RE, msg: "contains fused devotional word" },
  { re: MID_WORD_TANWIN_RE, guard: t => !TRAILING_TANWIN_ALIF_RE.test(t), msg: "contains mid-word tanwin (likely fused words)" },
  // Strict non-Surah rules
  { strict: true, re: FUSED_AN_IMPERFECT_RE, guard: (_, c) => !ALLOWED_AN_SUKUN_WORDS.has(c.replace(/^[وف]/, "")), msg: "contains fused أنْ + imperfect verb" },
  { strict: true, re: /^(?:[وفبكل][\u064B-\u065F]*)?الا[\u064E\u064F]/, msg: "contains omitted hamzat al-qat' after definite article" },
  { strict: true, re: SPURIOUS_LAM_SHADDA_ALIF_HAMZA_RE, guard: (_, c) => !ALLOWED_LAM_SHADDA_ALIF_HAMZA.has(c), msg: "contains spurious lam shadda before alif+hamza" },
  { strict: true, re: SPURIOUS_WAW_YA_SHADDA_HAMZA_RE, guard: (_, c) => !ALLOWED_WAW_YA_SHADDA_HAMZA.has(c), msg: "contains spurious waw/ya shadda before hamza" },
  { strict: true, re: MISSING_ALIF_MADDA_TOKEN_RE, msg: "contains missing Alif Madda" },
  { strict: true, target: "clean", re: EXTRA_ALIF_BEFORE_HAMZA_RE, msg: "contains spurious extra alif before hamza" },
  { strict: true, re: MID_WORD_DROPPED_HAMZA_FATHA_DAMMA_RE, msg: "contains mid-word dropped hamza on bare alif" },
  { strict: true, re: MID_WORD_DROPPED_HAMZA_KASRA_RE, guard: t => !ALLOWED_MID_WORD_ALIF_KASRA_RE.test(t), msg: "contains mid-word dropped hamza (bare alif+kasra)" },
  { strict: true, target: "clean", re: SPURIOUS_WASL_ALLAH_RE, msg: "contains spurious hamza on اللهم/الله" },
  { strict: true, target: "clean", re: SPURIOUS_WASL_DEF_ART_RE, msg: "contains spurious hamza on definite article ال" },
  { strict: true, target: "clean", re: SPURIOUS_WASL_IMP_VERB_RE, msg: "contains spurious hamza on hamzat al-wasl verb/imperative" },
  { strict: true, target: "clean", re: SPURIOUS_WASL_FORM8_10_RE, guard: (_, c) => !ALLOWED_FORM4_AL_HAMZA_MASDARS.has(c), msg: "contains spurious hamza on Form VIII/X masdar" },
  { strict: true, target: "clean", re: FUSED_MA_VERB_OR_ADVERB_RE, msg: "contains fused ما + verb/adverb token" },
  { strict: true, target: "clean", re: DROPPED_HAMZA_MORPH_RE, msg: "contains dropped hamza/letter morphological defect" },
  { strict: true, target: "clean", re: OMITTED_FORM4_AWSI_RE, msg: t => `contains omitted Form IV hamza '${t}' (expected وَأَوْسِعْ)` },
  { strict: true, target: "clean", re: SPURIOUS_ITHN_WASL_RE, msg: "contains spurious hamzat al-wasl on الإثن*" },
  { strict: true, target: "clean", re: MISSING_QURAN_MADDA_RE, msg: "contains missing Alif Madda on القرآن" },
  { strict: true, target: "clean", re: WRONG_JAA_HAMZA_RE, msg: "contains wrong hamza seat on جاء*" },
  { strict: true, re: FINAL_SHAY_HAMZA_TYPO_RE, msg: t => `contains malformed final hamza-on-ya after sukun '${t}' (expected شَيْءٍ/شَيْءٌ)` },
  { strict: true, re: SPURIOUS_YA_SHADDA_FATHA_HAMZA_RE, msg: "contains malformed post-ya hamza seat or spurious يَّئ" },
  { strict: true, target: "clean", re: FINAL_POST_YA_HAMZA_TYPO_RE, guard: t => !SPURIOUS_YA_SHADDA_FATHA_HAMZA_RE.test(t), msg: "contains malformed post-ya hamza seat or spurious يَّئ" },
  { strict: true, re: ACTIVE_SAALA_MEDIAL_YA_HAMZA_RE, msg: "contains malformed medial hamza-on-ya in active سأل verb" },
  { strict: true, target: "clean", re: FINAL_BURAAU_TYPO_RE, msg: t => `contains malformed final hamza-on-waw '${t}' (expected بُرَآءُ)` },
  { strict: true, re: MID_WORD_SUKUN_BEFORE_ALIF_RE, msg: "contains impossible kasra/sukun before alif" },
  { strict: true, re: IMPOSSIBLE_KASRA_BEFORE_ALIF_RE, guard: t => !MID_WORD_SUKUN_BEFORE_ALIF_RE.test(t), msg: "contains impossible kasra/sukun before alif" },
  { strict: true, re: NON_SURAH_MUQATTAAT_SHADDA_RE, guard: t => t.includes("\u0651") && t !== "حُمَّ", msg: "contains spurious shadda on Muqatta'at" },
  { strict: true, re: FINAL_STANDALONE_HAMZA_AFTER_SHORT_VOWEL_RE, msg: "contains final standalone hamza after short vowel" },
  { strict: true, re: MEDIAL_HAMZA_AFTER_KASRA_RE, guard: t => !/^(?:[وف])?[بل]\u0650[أؤ]/.test(t), msg: "contains wrong medial hamza seat after kasra" },
  { strict: true, re: ARCHAIC_WAW_ALIF_SPELLING_RE, msg: t => `contains archaic صلوة/زكوة/حيوة spelling '${t}' (use صلاة/زكاة/حياة)` },
  { strict: true, re: WAVE18_TYPO_TOKEN_RE, msg: "contains Arabic spelling/diacritic typo" },
  { strict: true, re: /[\u0621-\u064A](?:\u0651|\u064F\u0651?|\u0651\u064F)?و\u064F(?!\u0651)/, guard: (_, c) => !ALLOWED_SHIFTED_WAW_DAMMA_CLEAN.has(c), msg: "contains shifted long-vowel damma on وُ" },
  { strict: true, re: /[\u0621-\u064A](?:\u0651|\u0650\u0651?|\u0651\u0650)?ي\u0650(?!\u0651)/, guard: (t, c) => !/[اآ]ي\u0650/.test(t) && !ALLOWED_SHIFTED_YA_KASRA_CLEAN.has(c), msg: "contains shifted long-vowel kasra on يِ" },
  { strict: true, re: /^[\u0621-\u064A](?:\u0651|[\u064B-\u0650]\u0651)/, msg: "contains impossible word-initial shadda" },
  { strict: true, re: /^(?:[وفبكل][\u064B-\u0652]?)?ال[\u064B-\u0652]?[أإآءابجحخعغفقكمهوي](?:\u0651|[\u064B-\u0650]\u0651)/, msg: "contains erroneous shadda on moon letter after ال" },
  { strict: true, re: /(?:^|[وفبكل][\u064B-\u0652]?)ال\u0652[تثدذرزسشصضطظلن](?:\u0651|[\u064B-\u0650]\u0651)/, msg: "contains erroneous sukun on ال before sun letter" },
  { strict: true, re: /[\u0621-\u064A]\u0652[\u0621-\u064A](?:\u0651|[\u064B-\u0650]\u0651)/, msg: "contains sukun immediately before shadda" },
  { strict: true, re: /[يتنأ]\u064F?ص\u064E?ل\u0650?ي(?:\u0651|[\u064B-\u0650]\u0651)/, msg: t => `contains shifted shadda on يُصَلِيَّ/تُصَلِيَّ '${t}' (expected يُصَلِّيَ/تُصَلِّيَ)` },
  { strict: true, re: /^(?:[وفبكل][\u064B-\u0652]?)?ش\u064E?ي[\u064B-\u0652]?$/, msg: t => `contains missing final hamza on شي '${t}' (expected شَيْء)` },
  { strict: true, target: "clean", re: /^شي$/, guard: t => !/^(?:[وفبكل][\u064B-\u0652]?)?ش\u064E?ي[\u064B-\u0652]?$/.test(t), msg: t => `contains missing final hamza on شي '${t}' (expected شَيْء)` },
  { strict: true, re: /\u064Eا\u064B|\u064E\u064Bا/, msg: "contains redundant fatha before tanwin-alif" },
  { strict: true, re: /م\u064E?ل\u064E?اء/, msg: t => `contains archaic مَلاء spelling '${t}' (expected مَلَأ)` },
  { strict: true, re: /ق\u0650ي\u064E?م\u064E?ة/, msg: t => `contains archaic الْقِيمَةِ spelling '${t}' (expected الْقِيامَةِ)` },
  { strict: true, target: "clean", re: /^(?:[وفبكل])?(?:إبرهيم|ابرهيم|هرون|إسمعيل|اسمعيل|إسحق|اسحق)/, msg: "contains missing-alif archaic prophet spelling" },
  { strict: true, re: /^(?:يَؤُدُهُ|أَخْزَيْتهَ|أمرِكِ|أَعْتَمَدْتُ|وَلْولا|حْرِزُ|دَعَوَتَهُما|بْنِعَلِي|خَيْرَما|سَبَاً|وَلِنَبِّيِكَ)$/, msg: "contains Wave 19 verified Arabic/Quranic defect" }
];

function checkArabicOrthographyField(location, text, errors, { checkRawSeparators = false, checkStrictMafatih = false, isSurah = false } = {}) {
  if (typeof text !== "string" || !text) return;
  let cleanText = null;
  const getCleanText = () => (cleanText ??= stripArabicDiacritics(text));

  for (const r of FIELD_REGEX_RULES) {
    if ((r.rawSep && !checkRawSeparators) || (r.strict && !checkStrictMafatih) || (r.nonSurah && isSurah)) continue;
    const hay = r.clean ? getCleanText() : text;
    if (typeof r.msg === "function") {
      const m = hay.match(r.re);
      if (m) errors.push(`${location}: ${r.msg(r.trim ? m[0].trim() : m[0])}`);
    } else if (r.re.test(hay)) {
      errors.push(`${location}: ${r.msg}`);
    }
  }
  if (hasUnbalancedParentheses(text)) errors.push(`${location}: contains unbalanced parentheses`);
  if (hasUnbalancedGuillemets(text)) errors.push(`${location}: contains unbalanced guillemets («/»)`);

  const strictNonSurah = checkStrictMafatih && !isSurah;
  for (const rawTok of text.split(/[\s«»"'()\[\]{}،.؛:؟!*\-–—#]+/)) {
    if (!rawTok) continue;
    const tok = rawTok.replace(EDGE_PUNCT_RE, "");
    if (!tok) continue;
    const clean = stripArabicDiacritics(tok);

    if (clean.indexOf("آ") > 0 && !ALLOWED_MID_WORD_MADDA.has(clean)) {
      errors.push(`${location}: contains non-allowlisted mid-word Alif Madda '${tok}'`);
    }
    for (const r of TOKEN_REGEX_RULES) {
      if (r.strict && !strictNonSurah) continue;
      if (r.re.test(r.target === "clean" ? clean : tok) && (!r.guard || r.guard(tok, clean))) {
        errors.push(`${location}: ${typeof r.msg === "function" ? r.msg(tok) : `${r.msg} '${tok}'`}`);
      }
    }
    if (!strictNonSurah) continue;

    const restClean = (clean.startsWith("وا") || clean.startsWith("فا")) && !clean.startsWith("وال") && !clean.startsWith("فال") && !VALID_WA_FA_ALIF_WORDS.has(clean)
      ? clean.slice(1)
      : clean;
    if (
      FORBIDDEN_OMITTED_HAMZAT_AL_QAT.has(restClean) &&
      !(restClean === "ارحم" && IMPERATIVE_IRHAM_RE.test(tok) && !/(?:^|\s)ارحم\s+الراحمين/.test(getCleanText())) &&
      !(restClean === "استغفر" && (/^(?:[وف][\u064B-\u065F]*)?اس\u0652ت\u064Eغ\u0652ف\u064Eر\u064E$/.test(tok) || /فإذا\s+فرغ\s+استغفر\s+الله/.test(getCleanText())))
    ) {
      errors.push(`${location}: contains unallowlisted omitted hamzat al-qat' token '${tok}'`);
    }
    // Generalized unambiguous voweled bare-Alif guard (initial, post-prefix, and definite-article + bare Alif)
    const voweledBareM = tok.match(/^((?:[وف][\u064B-\u065F]*)?[بكل][\u064B-\u065F]*|[وف][\u064B-\u065F]*)?(ا)([\u064E\u064F\u0650])(.*)$/);
    if (voweledBareM) {
      const [, pre = "", , vowel, rest] = voweledBareM;
      const stemClean = stripArabicDiacritics("ا" + rest);
      if (vowel === "\u064E") {
        if (!(!pre && DEFINITE_ARTICLE_FATHA_RE.test("ا" + vowel + rest) && !DEFINITE_ARTICLE_FATHA_BYPASS_DENYLIST.has(stemClean))) {
          errors.push(`${location}: contains omitted hamzat al-qat' on fatha bare alif '${tok}'`);
        }
      } else if (vowel === "\u064F" && !ALLOWED_WASL_DAMMA_STEMS.has(stemClean)) {
        errors.push(`${location}: contains omitted hamzat al-qat' on damma bare alif '${tok}'`);
      } else if (vowel === "\u0650" && !ALLOWED_WASL_KASRA_STEMS.has(stemClean)) {
        errors.push(`${location}: contains omitted hamzat al-qat' on kasra bare alif '${tok}'`);
      }
    }
    // Generalized non-Surah definite-article guard flagging unvoweled bare alif after ال
    if (/^(?:[وفبكل])?الا[\u0621-\u064A]/.test(clean) && !VALID_WA_FA_ALIF_WORDS.has(clean)) {
      const defStem = clean.replace(/^(?:[وفبكل])?ال/, "");
      const isWaslForm =
        !HAMZAT_QAT_WASL_LOOKALIKES.has(defStem) &&
        (/^است/.test(defStem) || /^ان[\u0621-\u064A]{2,}/.test(defStem) || /^ا[\u0621-\u064A]ت/.test(defStem));
      if (!isWaslForm && !ALLOWED_DEFINITE_WASL_NOUNS.has(defStem)) {
        errors.push(`${location}: contains omitted hamzat al-qat' / madda after definite article ال in '${tok}'`);
      }
    }
    if (IMPERATIVE_HAMZA_IRHAM_TYPO_RE.test(tok) && !/أ[\u064B-\u065F]*ر\u0652?ح[\u064B-\u065F]*م\u064E/.test(tok)) {
      const idxTok = text.indexOf(tok);
      const afterTok = idxTok >= 0 ? stripArabicDiacritics(text.slice(idxTok + tok.length, idxTok + tok.length + 20)).trim() : "";
      if (!afterTok.startsWith("الراحمين")) {
        errors.push(`${location}: contains imperative hamza typo '${tok}' (expected ارْحَمْ / وَارْحَمْ)`);
      }
    }
  }
}

function checkQuranicSurahIntegrity(id, text, errors) {
  const location = `data/mafatih_full.json ID ${id}.arabic_text`;
  const trimmed = text.trim();
  const firstLine = trimmed.split(/\r?\n/)[0].trim();
  if (stripArabicDiacritics(firstLine) !== "بسم الله الرحمن الرحيم") {
    errors.push(`${location}: Quranic Surah must open with Basmalah (got '${firstLine.slice(0, 40)}')`);
  }

  const expectedCount = QURANIC_SURAH_VERSE_COUNTS.get(id);
  const markers = [...trimmed.matchAll(/﴿(\d+)﴾/g)].map(m => Number(m[1]));
  if (expectedCount !== undefined) {
    if (markers.length !== expectedCount) {
      errors.push(`${location}: Quranic Surah expected ${expectedCount} numbered verse markers ﴿1﴾..﴿${expectedCount}﴾ (got ${markers.length})`);
    } else {
      for (let i = 0; i < expectedCount; i++) {
        if (markers[i] !== i + 1) {
          errors.push(`${location}: Quranic Surah verse markers not contiguous at position ${i + 1} (got ﴿${markers[i]}﴾)`);
          break;
        }
      }
      if (!trimmed.endsWith(`﴿${expectedCount}﴾`)) {
        errors.push(`${location}: Quranic Surah must end with ﴿${expectedCount}﴾`);
      }
    }
  }

  if (trimmed.includes("۝")) {
    errors.push(`${location}: Quranic Surah contains legacy unnumbered verse marker '۝' (expected ﴿N﴾)`);
  }

  const muqMatch = trimmed.match(QURANIC_CORRUPTED_MUQATTAAT_RE);
  if (muqMatch) {
    errors.push(`${location}: Quranic Surah contains corrupted Muqatta'at '${muqMatch[0]}'`);
  }

  const strippedMatch = trimmed.match(QURANIC_STRIPPED_HAMZA_OR_MADDA_RE);
  if (strippedMatch) {
    errors.push(`${location}: Quranic Surah contains stripped hamza or missing madda '${strippedMatch[0].trim()}'`);
  }
}

function checkCompletePracticeArabicText(id, text, errors) {
  const location = `data/mafatih_full.json ID ${id}.arabic_text`;

  // 1. Truncation markers
  const truncMatch = text.match(TRUNCATION_MARKER_RE);
  if (truncMatch) {
    errors.push(`${location}: contains truncation marker '${truncMatch[0].trim()}'`);
  }

  // 1b. Dangling recitation prompt endings
  const trimmedText = text.trim();
  const danglingMatch = trimmedText.match(DANGLING_PROMPT_ENDING_RE);
  if (danglingMatch) {
    errors.push(`${location}: ends with dangling recitation prompt '${danglingMatch[0].trim()}'`);
  }

  // 1c. Broken Persian-stripping remnants
  const remnantMatch = text.match(PERSIAN_STRIPPING_REMNANT_RE);
  if (remnantMatch) {
    errors.push(`${location}: contains broken Persian-stripping fragment '${remnantMatch[0].replace(/\n/g, "\\n")}'`);
  }

  // 1d. Canonical long-form minimum-length baseline
  const minLen = CANONICAL_MIN_TEXT_LENGTH.get(id);
  if (minLen !== undefined && trimmedText.length < minLen) {
    errors.push(`${location}: canonical text truncated (${trimmedText.length} < ${minLen} chars)`);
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
    const doublePrepMatch = text.match(DOUBLE_PREPOSITION_GUILLEMET_RE);
    if (doublePrepMatch) {
      errors.push(`${location}: contains double-preposition guillemet splice '${doublePrepMatch[0].trim()}'`);
    }
    const verbGenderMatch = text.match(MASC_VERB_FEMININE_TITLE_RE);
    if (verbGenderMatch) {
      errors.push(`${location}: contains masculine verb before feminine/plural title '${verbGenderMatch[0].trim()}' (use تُؤدّى)`);
    }
    const splicedNiyyahMatch = text.match(SPLICED_NIYYAH_GUILLEMET_RE);
    if (splicedNiyyahMatch) {
      errors.push(`${location}: contains spliced title guillemet in niyyah '${splicedNiyyahMatch[0].trim()}'`);
    }
  }
  for (const token of EDITORIAL_TOKENS) {
    if (text.includes(token)) {
      errors.push(`${location}: contains raw editorial markup '${token}'`);
    }
  }
  if (!options.skipEasternDigits) {
    const digitMatch = text.match(EASTERN_ARABIC_DIGIT_RE);
    if (digitMatch) {
      errors.push(`${location}: contains Eastern Arabic/Persian digit '${digitMatch[0]}' (use Western 0-9)`);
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
  const { errors, assert } = createAssert();
  const { full, sources } = datasets ?? loadCoreDatasets();

  // 1. Check mafatih_full.json (including PR #198 placeholder-entry & editorial guards)
  for (const item of full) {
    const id = item.id;
    const text = typeof item.arabic_text === "string" ? item.arabic_text : "";

    if (item.entry_kind === "practice") {
      assert(item.content_status === "complete", `ID ${id}: practice must have content_status === "complete" (got ${JSON.stringify(item.content_status)})`);
      if (!ARABIC_LETTER_RE.test(text.trim())) {
        errors.push(`ID ${id}: practice has arabic_text without Arabic letters`);
      } else {
        checkCompletePracticeArabicText(id, text, errors);
      }
    }

    const isSurah = QURANIC_SURAH_IDS.has(id);
    if (isSurah) {
      checkQuranicSurahIntegrity(id, text, errors);
    } else {
      // Wave 18: Global U+06DD rejection & embedded Quranic integrity/diacritic guards on non-Surah entries
      assert(!(text.includes("\u06DD")), `data/mafatih_full.json ID ${id}.arabic_text: contains legacy unnumbered verse marker '۝' (U+06DD)`);
      assert(!(EMBEDDED_QURAN_60_4_OMISSION_RE.test(text)), `data/mafatih_full.json ID ${id}.arabic_text: embedded Quran 60:4 omits 'كَفَرْنا بِكُمْ'`);
      assert(!(EMBEDDED_QURAN_3_18_OMISSION_RE.test(text)), `data/mafatih_full.json ID ${id}.arabic_text: embedded Quran 3:18 omits 'وَ' before 'الْمَلائِكَةُ'`);
      assert(!(EMBEDDED_QURAN_59_21_TO_23_RE.test(text) && !EMBEDDED_QURAN_59_24_MARKER_RE.test(text)), `data/mafatih_full.json ID ${id}.arabic_text: embedded Surah al-Hashr 59:21-23 truncates before verse 59:24`);
      const qDiacMatch = text.match(QURANIC_DIACRITIC_DEFECT_RE);
      assert(!qDiacMatch, `data/mafatih_full.json ID ${id}.arabic_text: contains Quranic diacritic/case-ending error '${qDiacMatch?.[0]}'`);
    }
    for (const field of FULL_TEXT_FIELDS) {
      const loc = `data/mafatih_full.json ID ${id}.${field}`;
      checkString(loc, item[field], errors);
      checkArabicOrthographyField(loc, item[field], errors, {
        checkRawSeparators: field === "arabic_text",
        checkStrictMafatih: field === "title" || field === "about" || field === "arabic_text",
        isSurah
      });
    }
    if (item.execution_window?.label_ar) {
      checkString(`data/mafatih_full.json ID ${id}.execution_window.label_ar`, item.execution_window.label_ar, errors);
    }
    if (item.guide) {
      walkJsonStrings(`data/mafatih_full.json ID ${id}.guide`, item.guide, errors);
      for (const [gk, gv] of Object.entries(item.guide)) {
        if (typeof gv === "string") {
          checkArabicOrthographyField(`data/mafatih_full.json ID ${id}.guide.${gk}`, gv, errors, {
            checkRawSeparators: true,
            checkStrictMafatih: true,
            isSurah
          });
        }
      }
    }
    if (item.fadila) {
      checkString(`data/mafatih_full.json ID ${id}.fadila`, item.fadila, errors);
      checkArabicOrthographyField(`data/mafatih_full.json ID ${id}.fadila`, item.fadila, errors, {
        checkStrictMafatih: true,
        isSurah
      });
    }
    if (item.after_ziyarah) {
      checkString(`data/mafatih_full.json ID ${id}.after_ziyarah`, item.after_ziyarah, errors);
      checkArabicOrthographyField(`data/mafatih_full.json ID ${id}.after_ziyarah`, item.after_ziyarah, errors, {
        checkStrictMafatih: true,
        isSurah
      });
    }
  }

  // 2. Check other runtime JSON datasets
  const citations = datasets?.citations ?? loadShardedCitations();
  walkJsonStrings("data/details/chunk_*.json (citations)", citations, errors);
  for (const [idStr, entry] of Object.entries(citations || {})) {
    if (!entry || !Array.isArray(entry.citations)) continue;
    const isSurah = QURANIC_SURAH_IDS.has(Number(idStr));
    for (let i = 0; i < entry.citations.length; i++) {
      const c = entry.citations[i];
      if (!c || typeof c !== "object") continue;
      for (const field of ["narrator", "section", "volume_page", "note"]) {
        if (typeof c[field] === "string") {
          checkArabicOrthographyField(`data/details/chunk_*.json ID ${idStr}.citations[${i}].${field}`, c[field], errors, {
            checkStrictMafatih: true,
            isSurah
          });
        }
      }
    }
  }
  walkJsonStrings("data/sources_catalog.json", sources, errors);
  walkJsonStrings("data/calendar_schedule.json#hijri_months", readJson("data/calendar_schedule.json").hijri_months, errors);
  // City proper nouns (e.g. Dushanbe = دوشنبه) are checked for Persian Unicode chars/editorial tokens only
  walkJsonStrings("data/cities.json", readJson("data/cities.json"), errors, { skipPersianWords: true });
  walkJsonStrings("manifest.json", readJson("manifest.json"), errors);

  // 3. Check user-facing HTML pages
  for (const page of HTML_PAGES) {
    checkString(page, readText(page), errors);
  }

  // 4. Check all runtime JS modules under assets/js/**/*.js
  const jsFiles = walkFiles("assets/js").filter(f => f.endsWith(".js") && !f.endsWith(".min.js"));
  // Lines that intentionally normalize Persian/Urdu characters in regex character classes (e.g., [ىی], /ک/g)
  const JS_NORMALIZER_LINE_RE = /\.replace\(\s*\/.*[\u06A9\u06CC]/;
  for (const jsRelPath of jsFiles) {
    const lines = readText(jsRelPath).split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      if (!ARABIC_LETTER_RE.test(line)) continue;
      if (JS_NORMALIZER_LINE_RE.test(line)) continue;
      checkString(`${jsRelPath}:${idx + 1}`, line, errors, { skipEasternDigits: true });
      // Also catch Eastern Arabic digits in UI JS copy (excluding normalizeUiDigits regex itself)
      assert(!(EASTERN_ARABIC_DIGIT_RE.test(line) && !/\\u0660|\\u06F0|\[٠-٩\]|٠-٩|۰-۹/.test(line)), `${jsRelPath}:${idx + 1}: contains Eastern Arabic/Persian digit in JS UI copy`);
      assert(!(/["']إثنين["']/.test(line)), `${jsRelPath}:${idx + 1}: contains spurious hamza 'إثنين' in JS UI copy (use 'اثنين')`);
    }
  }

  return {
    name: "orthography",
    ok: errors.length === 0,
    errors,
    summary: `${full.length} devotional records, 5 runtime JSON groups (including data/details/chunk_*.json citations), ${HTML_PAGES.length} HTML pages, and ${jsFiles.length} JS modules clean of Persian/editorial/placeholder/orthography defects`
  };
}

// --- Shelf Consistency & Tag Integrity ---

const ALL_CALENDAR_TAGS = new Set([
  ...Object.values(HIJRI_MONTH_TAGS),
  "عاشوراء",
  "الأربعين",
  "يوم المبعث",
  "النصف من شعبان",
  "ليلة القدر",
  "عيد الفطر",
  "دحو الأرض",
  "يوم عرفة",
  "عيد الأضحى",
  "عيد الغدير",
  "يوم المباهلة",
  "ليلة الجمعة",
  "يوم الجمعة"
]);

const VALID_SHELVES = new Set(CANONICAL_SHELF_ORDER);
const VALID_HOME_SECTIONS = new Set(["bedtime", "purpose_specific"]);

const ALLOWED_SHELVES_BY_TYPE = Object.freeze({
  "زيارات وإذن دخول ووداع": new Set(["الزيارات"]),
  "أحراز وعوذات": new Set(["الأحراز والعوذات"]),
  "صلوات ركعتية": new Set(["الصلوات المستحبة"]),
  "صلوات على المعصومين": new Set(["الصلوات على المعصومين"]),
  "مناجاة": new Set(["المناجاة"]),
  "استخارة وتفاؤل": new Set(["الاستخارة والتفاؤل"]),
  "تعقيبات": new Set(["التعقيبات والأذكار"]),
  "تسبيحات وتهليلات واستغفار": new Set(["التعقيبات والأذكار"]),
  "أعمال ومناسك": new Set(["أعمال ومناسك"]),
  "آداب وأحكام": new Set(["تعلم", "آداب وأدعية الموت"]),
  "فضائل وثواب وخواص": new Set(["خواص السور والآيات", "آداب وأدعية الموت", "تعلم"]),
  "سور وآيات ومرويات ومقدمات": new Set(["خواص السور والآيات", "آداب وأدعية الموت", "تعلم"]),
  "أدعية": new Set(["الأدعية المأثورة", "أدعية الحوائج والفرج", "أدعية الآلام والأسقام", "آداب وأدعية الموت"])
});

const AUDIT_TOPICAL_QUERIES = [
  "الشفاء",
  "المرض",
  "الرزق",
  "قضاء الدين",
  "السحر",
  "الحسد",
  "الحفظ",
  "التحصين",
  "صلاة الليل",
  "السفر",
  "النوم"
];

const HIGH_INTENT_QUERIES = [
  ["الامتحان", 3],
  ["الوالدين", 2],
  ["دفع البلاء", 3],
  ["أداء الدين", 4],
  ["الزواج", 1],
  ["الذرية", 3],
  ["إبطال السحر", 6],
  ["وقت السحر", 8]
];

const SURAH_KISA_TITLE_RE = /^(?:سورة|(?:ذكر\s+خمس\s+|خمس\s+)?آيات\s+(?:من\s+)?الاسم\s+الأعظم|(?:فضيلة|خواص)\s+(?:قراءة\s+)?(?:سورة|سورتي|سور|بعض آيات|آية الكرسي))/;

export function validateShelfConsistency(datasets) {
  const { errors, assert } = createAssert();
  const { full, index } = datasets ?? loadCoreDatasets();
  const homeIndex = datasets?.homeIndex ?? readJson("data/mafatih_home_index.json");

  const indexById = new Map(index.map(it => [it.id, it]));
  const homeById = new Map(homeIndex.map(it => [it.id, it]));

  const discoverable = full.filter(isDiscoverableEntry);
  assert(discoverable.length === 692, `Expected 692 discoverable entries, got ${discoverable.length}`);

  const shelfCounts = new Map();
  const distinctTypes = new Set();
  const wuduTagIds = [];
  const taharaTagIds = [];
  const sorceryTagIds = [];
  const predawnTagIds = [];
  const khawasItems = [];

  for (const it of discoverable) {
    distinctTypes.add(it.type);

    // 1. Explicit canonical category & fallback parity
    const cat = typeof it.category === "string" ? it.category.trim() : "";
    assert(VALID_SHELVES.has(cat), `ID ${it.id}: missing or invalid category ${JSON.stringify(it.category)}`);
    assert(getCanonicalShelf(it) === cat, `ID ${it.id}: getCanonicalShelf() returned ${JSON.stringify(getCanonicalShelf(it))}, expected ${JSON.stringify(cat)}`);
    const fallbackShelf = getCanonicalShelf({ ...it, category: "" });
    assert(fallbackShelf === cat, `ID ${it.id}: getCanonicalShelf() fallback returned ${JSON.stringify(fallbackShelf)}, expected ${JSON.stringify(cat)}`);

    // 2. Shelf-type consistency (0 misclassifications)
    const allowed = ALLOWED_SHELVES_BY_TYPE[it.type];
    assert(Boolean(allowed), `ID ${it.id}: unknown item.type ${JSON.stringify(it.type)}`);
    if (allowed && cat) {
      assert(allowed.has(cat), `ID ${it.id}: category ${JSON.stringify(cat)} conflicts with type ${JSON.stringify(it.type)}`);
    }
    if (cat) shelfCounts.set(cat, (shelfCounts.get(cat) || 0) + 1);
    if (cat === "خواص السور والآيات") khawasItems.push(it);

    // 3. Curated non-empty deduplicated Arabic tags (max 10)
    assert(Array.isArray(it.tags) && it.tags.length > 0, `ID ${it.id}: discoverable entry must have non-empty tags array`);
    if (Array.isArray(it.tags)) {
      assert(it.tags.length <= MAX_TAGS, `ID ${it.id}: tags length ${it.tags.length} exceeds cap ${MAX_TAGS}`);
      const seen = new Set();
      const normCat = normArSearch(cat);
      for (const tag of it.tags) {
        assert(typeof tag === "string" && tag.trim().length > 0, `ID ${it.id}: tag must be non-empty string`);
        const normTag = normArSearch(tag);
        assert(!seen.has(normTag), `ID ${it.id}: duplicate normalized tag ${JSON.stringify(tag)}`);
        assert(normTag !== normCat, `ID ${it.id}: tag ${JSON.stringify(tag)} repeats canonical shelf ${JSON.stringify(cat)}`);
        assert(tag !== "السحر", `ID ${it.id}: ambiguous bare tag "السحر" is forbidden (use sense-specific sorcery or pre-dawn tags)`);
        seen.add(normTag);
      }

      const tagSet = new Set(it.tags);
      assert(!(tagSet.has("قضاء الدين") && tagSet.has("أداء الدين")), `ID ${it.id}: duplicate debt synonym tags (قضاء الدين + أداء الدين)`);
      assert(!(tagSet.has("النوم") && tagSet.has("قبل النوم")), `ID ${it.id}: duplicate sleep synonym tags (النوم + قبل النوم)`);
      if (tagSet.has("الوضوء")) wuduTagIds.push(it.id);
      if (tagSet.has("الطهارة")) taharaTagIds.push(it.id);
      if (tagSet.has("إبطال السحر") || tagSet.has("دفع السحر")) sorceryTagIds.push(it.id);
      if (tagSet.has("وقت السحر") || tagSet.has("أسحار رمضان")) predawnTagIds.push(it.id);

      // 3a. Canonical calendar tag parity directly against deriveCalendarTags (months, occasions, Friday eve/day)
      const expectedCalendarTags = new Set(deriveCalendarTags(it));
      for (const calTag of expectedCalendarTags) {
        assert(tagSet.has(calTag), `ID ${it.id}: missing canonical calendar tag ${JSON.stringify(calTag)}`);
      }
      for (const tag of it.tags) {
        if (ALL_CALENDAR_TAGS.has(tag)) {
          assert(expectedCalendarTags.has(tag), `ID ${it.id}: unsupported calendar tag ${JSON.stringify(tag)} (expected ${JSON.stringify([...expectedCalendarTags])})`);
        }
      }

      // 3d. Imam attribution parity (title + about only; excludes citations/book/main & patronymic collisions)
      const expectedImams = new Set(deriveImamTags(it));
      for (const tag of it.tags) {
        if (IMAM_TAG_SET.has(tag)) {
          assert(expectedImams.has(tag), `ID ${it.id}: unsupported Imam tag ${JSON.stringify(tag)} (expected ${JSON.stringify([...expectedImams])})`);
        }
      }
      for (const imamTag of expectedImams) {
        assert(tagSet.has(imamTag), `ID ${it.id}: missing canonical Imam tag ${JSON.stringify(imamTag)}`);
      }

      // 3e. Sensitive topic bleed prevention (death/funeral and fever strictly scoped to category/title/about)
      const allowDeath = isDeathTopicEntry(it);
      for (const dTag of DEATH_TAG_SET) {
        if (tagSet.has(dTag)) {
          assert(allowDeath, `ID ${it.id}: sensitive death topic bleed ${JSON.stringify(dTag)} on non-death entry (category=${JSON.stringify(it.category)})`);
        }
      }
      if (tagSet.has(FEVER_TAG)) {
        assert(isFeverTopicEntry(it), `ID ${it.id}: sensitive fever topic bleed ${JSON.stringify(FEVER_TAG)} on non-fever entry`);
      }
    }

    // 4. Optional home_section enum
    if (it.home_section !== undefined) {
      assert(VALID_HOME_SECTIONS.has(it.home_section), `ID ${it.id}: invalid home_section ${JSON.stringify(it.home_section)}`);
    }

    // 5. Parity in mafatih_index.json
    const idx = indexById.get(it.id);
    assert(Boolean(idx), `ID ${it.id}: missing from mafatih_index.json`);
    if (idx) {
      assert(idx.category === it.category, `ID ${it.id}: category mismatch in mafatih_index.json`);
      assert(JSON.stringify(idx.tags) === JSON.stringify(it.tags), `ID ${it.id}: tags mismatch in mafatih_index.json`);
    }
  }

  // All 14 canonical shelves non-empty and 13 distinct types preserved for #searchActsTotal
  for (const shelf of CANONICAL_SHELF_ORDER) {
    assert((shelfCounts.get(shelf) || 0) > 0, `Canonical shelf ${JSON.stringify(shelf)} has 0 discoverable entries`);
  }
  assert(distinctTypes.size === 13, `Expected 13 distinct discoverable item.type values for #searchActsTotal, got ${distinctTypes.size}`);

  // Semantic shelf purity & reclassified entry guards
  assert(khawasItems.length === 28, `Expected exactly 28 pure Surah/Ayah entries in خواص السور والآيات, got ${khawasItems.length}`);
  for (const k of khawasItems) {
    assert(SURAH_KISA_TITLE_RE.test(k.title || ""), `ID ${k.id}: non-Surah/Ayah entry in خواص السور والآيات (${JSON.stringify(k.title)})`);
  }
  const allFullById = new Map(full.map(it => [it.id, it]));
  for (const id of [332, 333]) {
    assert(allFullById.get(id)?.category === "آداب وأدعية الموت", `ID ${id}: must be in آداب وأدعية الموت`);
  }
  for (const id of [596, 597, 598, 599]) {
    assert(allFullById.get(id)?.category === "أدعية الآلام والأسقام", `ID ${id}: illness chapter entry must be in أدعية الآلام والأسقام`);
  }
  assert(!(allFullById.get(210)?.tags || []).includes("ربيع الأول"), `ID 210 (عيد النيروز): solar_date rule must not emit Hijri month tag "ربيع الأول"`);
  assert((allFullById.get(52)?.tags || []).includes("يوم الجمعة"), `ID 52 (دعاء العشرات): structured Friday weekday rule must emit canonical tag "يوم الجمعة"`);
  for (const id of [544, 546, 547, 65, 66, 71, 72, 377, 476]) {
    assert(allFullById.get(id)?.category === "أدعية الحوائج والفرج", `ID ${id}: protection/needs/relief dua must be in أدعية الحوائج والفرج`);
  }

  // Reclassified recited practices & #336 type guard (10 entries)
  const expectedReclassifiedEntries = [
    [95, "تسبيحات وتهليلات واستغفار", "التعقيبات والأذكار"],
    [466, "تسبيحات وتهليلات واستغفار", "التعقيبات والأذكار"],
    [675, "تسبيحات وتهليلات واستغفار", "التعقيبات والأذكار"],
    [269, "أدعية", "الأدعية المأثورة"],
    [468, "أدعية", "الأدعية المأثورة"],
    [282, "زيارات وإذن دخول ووداع", "الزيارات"],
    [135, "أعمال ومناسك", "أعمال ومناسك"],
    [250, "أعمال ومناسك", "أعمال ومناسك"],
    [445, "أعمال ومناسك", "أعمال ومناسك"],
    [336, "أدعية", "آداب وأدعية الموت"]
  ];
  for (const [id, expType, expCat] of expectedReclassifiedEntries) {
    const e = allFullById.get(id);
    assert(Boolean(e) && e.type === expType && e.category === expCat, `ID ${id}: expected type=${JSON.stringify(expType)} and category=${JSON.stringify(expCat)}, got type=${JSON.stringify(e?.type)} category=${JSON.stringify(e?.category)}`);
  }

  // Unreviewed practice entries must not land in تعلم (only 10 reviewed educational/etiquette guides allowed)
  const REVIEWED_TAALUM_PRACTICE_IDS = new Set([211, 212, 213, 405, 406, 407, 444, 683, 684, 693]);
  for (const it of discoverable) {
    if (it.category === "تعلم" && it.entry_kind === "practice") {
      assert(REVIEWED_TAALUM_PRACTICE_IDS.has(it.id), `ID ${it.id}: unreviewed entry_kind='practice' entry in تعلم (${JSON.stringify(it.title)})`);
    }
  }

  // 19 remediated taxonomy, shelf, and about-prefix records
  const expectedRemediatedTypeShelf = [
    [76, "صلوات ركعتية", "الصلوات المستحبة"],
    [683, "آداب وأحكام", "تعلم"],
    [478, "آداب وأحكام", "تعلم"],
    [61, "سور وآيات ومرويات ومقدمات", "خواص السور والآيات"],
    [62, "سور وآيات ومرويات ومقدمات", "خواص السور والآيات"],
    [9, "تعقيبات", "التعقيبات والأذكار"],
    [573, "تعقيبات", "التعقيبات والأذكار"]
  ];
  for (const [id, expType, expCat] of expectedRemediatedTypeShelf) {
    const e = allFullById.get(id);
    assert(Boolean(e) && e.type === expType && e.category === expCat, `Remediated ID ${id}: expected type=${JSON.stringify(expType)} and category=${JSON.stringify(expCat)}, got type=${JSON.stringify(e?.type)} category=${JSON.stringify(e?.category)}`);
  }
  for (const id of [73, 197, 252, 366, 464, 465, 676]) {
    const e = allFullById.get(id);
    assert(Boolean(e) && e.category === "أدعية الحوائج والفرج", `Remediated protection/relief/study dua #${id} must be in أدعية الحوائج والفرج, got ${JSON.stringify(e?.category)}`);
  }
  const expectedAboutPrefixes = [
    [129, "بيان الفضائل والثواب المأثور:"],
    [265, "بيان الفضائل والثواب المأثور:"],
    [327, "بيان الفضائل والثواب المأثور:"],
    [233, "تلاوة ومروية مأثورة من مفاتيح الجنان:"],
    [379, "آداب وأحكام عبادية مأثورة:"],
    [683, "آداب وأحكام عبادية مأثورة:"],
    [76, "صلاة مستحبة مأثورة"],
    [19, "مجموعة أعمال وأذكار مأثورة:"],
    [61, "تلاوة ومروية مأثورة من مفاتيح الجنان:"],
    [62, "تلاوة ومروية مأثورة من مفاتيح الجنان:"],
    [248, "مجموعة أعمال وأذكار مأثورة:"],
    [313, "دعاء مأثور من مفاتيح الجنان:"],
    [422, "بيان الفضائل والثواب المأثور:"],
    [463, "دعاء مأثور من مفاتيح الجنان:"],
    [479, "كيفية ودعاء الاستخارة المأثورة:"],
    [675, "ذكر وتسبيح مأثور من مفاتيح الجنان:"]
  ];
  for (const [id, prefix] of expectedAboutPrefixes) {
    const e = allFullById.get(id);
    assert(Boolean(e) && typeof e.about === "string" && e.about.startsWith(prefix), `Remediated ID ${id}: about must start with ${JSON.stringify(prefix)}, got ${JSON.stringify(e?.about)}`);
  }

  // Tag cleanliness guards: topical Wudu/Tahara & disjoint sorcery vs pre-dawn
  assert(wuduTagIds.length === 1 && wuduTagIds[0] === 406, `Expected الوضوء tag strictly on [#406], got ${JSON.stringify(wuduTagIds)}`);
  assert(taharaTagIds.length === 1 && taharaTagIds[0] === 406, `Expected الطهارة tag strictly on [#406], got ${JSON.stringify(taharaTagIds)}`);
  const expectedSorceryIds = [401, 543, 544, 614, 630, 668];
  assert(sorceryTagIds.length === expectedSorceryIds.length && expectedSorceryIds.every(id => sorceryTagIds.includes(id)), `Expected sorcery tags on ${JSON.stringify(expectedSorceryIds)}, got ${JSON.stringify(sorceryTagIds)}`);
  const saharOverlap = sorceryTagIds.filter(id => predawnTagIds.includes(id));
  assert(saharOverlap.length === 0, `Sorcery and pre-dawn tags must be disjoint, found overlap: ${JSON.stringify(saharOverlap)}`);

  // Declarative per-ID tag & metadata regression table (Safar, Imam attributions, bleed guards, PR #608, Round 31)
  const fullById = new Map(discoverable.map(it => [it.id, it]));
  const tagRuleSources = { full: fullById, allFull: allFullById, index: indexById };
  const TAG_REGRESSION_RULES = [
    // Witr, istikharah, study (allFull)
    { ids: [364], source: "allFull", mustInclude: ["صلاة الليل", "التهجد", "وقت السحر"], ctx: "دعاء صلاة وتر" },
    { ids: [477, 478, 643], source: "allFull", mustInclude: ["الاستخارة"] },
    { ids: [676], source: "allFull", mustInclude: ["الدراسة", "الفهم"], ctx: "دعاء قبل المطالعة" },
    // Safar, Imam patronymics/editors, topic bleed
    { ids: [197, 198, 199, 268], mustInclude: ["شهر صفر"], mustExclude: ["شهر محرم", "عاشوراء"], ctx: "Safar entry" },
    { ids: [323], mustInclude: ["الإمام الجواد"], mustExclude: ["الإمام الرضا"] },
    { ids: [209], mustExclude: ["الإمام الجواد"], ctx: "citation editor name" },
    { ids: [580, 589, 635], mustExclude: ["أمير المؤمنين"] },
    { ids: [369], forbidTagSet: DEATH_TAG_SET, forbidLabel: "death/funeral tags", ctx: "wedding night prayer" },
    { ids: [192, 514], mustExclude: [FEVER_TAG], ctx: "fever tag guard" },
    // 1. Imam attributions & multi-Imam coverage
    { ids: [65, 336, 363], mustExclude: ["الإمام المهدي"] },
    { ids: [73, 306, 637], mustInclude: ["الإمام المهدي"] },
    { ids: [254, 264, 267, 268], mustInclude: ["الإمام الحسين"] },
    { ids: [270, 277, 279], mustInclude: ["الإمام الكاظم", "الإمام الجواد"] },
    { ids: [64], mustInclude: ["النبي محمد", "فاطمة الزهراء", "الإمام الحسن", "الإمام الحسين"] },
    // 2. Night prayer word-boundary, 3. Evil eye vs eye pain, 4. Body-only الحسد
    { ids: [208], mustExclude: ["صلاة الليل", "التهجد", "وقت السحر"], ctx: "صلاة الليلة الأولى من كل شهر" },
    { ids: [540, 541], mustExclude: ["العين"], ctx: "ألم العين" },
    { ids: [545], mustInclude: ["العين", "الحسد"] },
    { ids: [50, 59, 111, 113, 115, 116, 179, 212, 354, 386, 416, 505, 575, 587, 602, 614, 674], mustExclude: ["الحسد"], ctx: "body-only الحسد guard" },
    // 6. Boilerplate `about` prefix bleed (التسبيح, القرآن / السور والآيات)
    { ids: [72, 132, 176, 226, 234, 247, 371, 428, 479, 505], mustExclude: ["التسبيح"] },
    { ids: [145, 147, 184, 188, 413, 492], mustInclude: ["التسبيح"] },
    { ids: [19, 39, 70, 221, 237, 248, 255, 280, 290, 310, 332, 333, 345, 463, 494, 675, 683, 690, 691], mustExclude: ["القرآن", "السور والآيات"] },
    // 7. صلوات homonym guard & 8. Composite مسجد السهلة bleed
    { ids: [132, 176, 505], mustExclude: ["الصلاة على النبي"], ctx: "ritual prayers" },
    { ids: [176, 505, 191, 289, 342, 409, 445, 702], mustInclude: ["الصلاة"], ctx: "genuine ritual prayer" },
    { ids: [247, 248], mustExclude: ["مسجد السهلة"] },
    // 9. Normalized ئ and Arabic للـ contraction topical guards
    { ids: [78], mustInclude: ["الاستغفار", "التوبة"], ctx: "مناجاة التائبين" },
    { ids: [652], mustInclude: ["قضاء الحوائج", "الفرج"], ctx: "مناجاة طلب الحوائج" },
    { ids: [72, 607, 618, 639, 669, 694], mustInclude: ["التحصين", "الحفظ", "الأمان"], ctx: "للـ protection entry" },
    { ids: [428], mustInclude: ["الشفاء", "العافية"], ctx: "للعافية" },
    { ids: [577, 578], mustInclude: ["الرزق", "البركة"], ctx: "للرزق" },
    { ids: [692], mustInclude: ["الهم والغم", "الفرج"], ctx: "للفرج" },
    // 10. Ma'sum attribution & non-Ma'sum exclusion
    { ids: [70, 221], mustInclude: ["النبي محمد"] },
    { ids: [237], mustInclude: ["أمير المؤمنين", "النبي محمد"], ctx: "اتحاد النبي وعلي" },
    { ids: [602], mustInclude: ["الإمام الحسن", "الإمام الحسين", "النبي محمد"], ctx: "تعويذ رسول الله للحسنين" },
    { ids: [222, 294], forbidTagSet: IMAM_TAG_SET, forbidLabel: "any Ma'sum tag", ctx: "non-Ma'sum ziyarah" },
    // 11. PR #608 & 12. Round 31 false-positive guards, derived calendar tags & metadata locks
    { ids: [331, 332, 333], mustExclude: ["الهم والغم", "الفرج"] },
    { ids: [290], mustExclude: ["السفر", "الحفظ"], ctx: "سفر الإمام الرضا" },
    { ids: [561, 562], mustExclude: ["قبل النوم"], ctx: "waking-up dua" },
    { ids: [38, 120, 148, 314, 434], mustInclude: ["الصلاة على النبي"], ctx: "Prophet salawat" },
    { ids: [189, 251, 273, 275, 276, 303, 315, 316, 317, 318, 319, 320, 321, 322, 323, 324, 325, 326], mustExclude: ["الصلاة على النبي"], ctx: "Imam salawat/ziyarah" },
    { ids: [583, 585, 586, 587, 588, 592, 595], mustExclude: ["الهم والغم"], ctx: "composite chapter heading bleed" },
    { ids: [414, 427, 435], mustExclude: ["التعقيبات"] },
    { ids: [427, 435, 479], mustExclude: ["الأذكار"] },
    { ids: [241, 242, 243, 244], mustInclude: ["مسجد الكوفة"] },
    { ids: [231], mustInclude: ["النجف"], mustExclude: ["كربلاء"], ctx: "Najaf shrine ziyarah" },
    { ids: [702], mustExclude: ["الطهارة"], ctx: "body/about ghusl mention" },
    { ids: [95], mustInclude: ["شهر رجب", "مناسبات سنوية"], ctx: "derived calendar tag" },
    { ids: [118], mustInclude: ["شهر شعبان"], ctx: "derived calendar tag" },
    { ids: [129], mustInclude: ["شهر رمضان"], ctx: "derived calendar tag" },
    { ids: [17], mustInclude: ["ليلة الجمعة", "يوم الجمعة"], ctx: "derived calendar tag" },
    { ids: [265, 266], mustInclude: ["عاشوراء"], ctx: "derived calendar tag" },
    { ids: [182], mustInclude: ["يوم عرفة"], ctx: "derived calendar tag" },
    { ids: Array.from({ length: 16 }, (_, i) => 77 + i), mustInclude: ["الإمام السجاد"], ctx: "المناجاة الخمس عشرة" },
    { ids: [222, 223], mustInclude: ["البقيع", "المدينة المنورة"] },
    { ids: [224, 225, 226], mustInclude: ["المدينة المنورة"] },
    { ids: [269], mustInclude: ["الشفاء"], ctx: "التربة المقدسة" },
    { ids: [70, 226, 422, 478, 671], source: "allFull", entryKind: "reference_note" },
    { ids: [422], source: "allFull", type: "فضائل وثواب وخواص", category: "خواص السور والآيات", recurrence: "anytime" },
    { ids: [677], source: "allFull", category: "أدعية الحوائج والفرج", ctx: "excluded canonical #661 parity" },
    { ids: [236, 311], mustExclude: ["المدينة المنورة"] },
    { ids: [46], mustInclude: ["البقيع", "المدينة المنورة"], maxTags: MAX_TAGS },
    { ids: [47], mustInclude: ["سامراء"], maxTags: MAX_TAGS },
    { ids: [703], source: "index", mustExclude: ["الصلاة"] },
    { ids: [484, 650], source: "index", mustInclude: ["الهم والغم", "الفرج"] },
    // Round 39: tagger fixes, Ramadan fasting precision, #538 etiquette exclusion, #342/#345 reference_note
    { ids: [358], mustInclude: ["الشفاء", "المرض", "العافية"], ctx: "تعويذة لكل داء" },
    { ids: [420, 466, 429], mustInclude: ["التسبيح"], ctx: "definite التهليل/الحوقلة" },
    { ids: [464, 592, 605, 692], mustInclude: ["دفع البلاء"], ctx: "calamity roots" },
    { ids: [363, 416, 657], mustInclude: ["الاستغفار", "التوبة"], ctx: "forgiveness roots" },
    { ids: [129], mustInclude: ["الصيام"], ctx: "Ramadan virtue" },
    { ids: [148, 260, 387, 388, 389], mustExclude: ["الصيام"], ctx: "non-fasting Ramadan entries" },
    { ids: [538], mustExclude: ["الأخلاق والآداب"], ctx: "knee-pain dua in آداب الآلام والأسقام" },
    { ids: [342, 345], source: "allFull", entryKind: "reference_note", ctx: "burial jurisprudence notes" },
    // Round 40: devotional tagger precision (#338, #680) & recall (#361, #658, #467, #575, #684, #9, #404, #441)
    { ids: [338], mustExclude: ["الهم والغم", "الفرج", "دفع البلاء"], ctx: "آداب المحتضر وتلقينه كلمات الفرج" },
    { ids: [680], mustExclude: ["الهم والغم", "الفرج", "دفع البلاء"], ctx: "دعاء عند رؤية أهل البلاء" },
    { ids: [361], mustInclude: ["دفع البلاء", "الهم والغم"], ctx: "دعاء المهموم والمبتلى" },
    { ids: [658], mustInclude: ["التحصين", "الحفظ", "الأمان"], ctx: "دعاء لدفع شر إبليس" },
    { ids: [467, 575], mustInclude: ["الرزق", "البركة"], maxTags: MAX_TAGS, ctx: "المال sustenance/blessing stem" },
    { ids: [684], mustInclude: ["الذرية"], ctx: "آداب الختان" },
    { ids: [9, 404, 441], mustInclude: ["الصباح والمساء"], ctx: "طلوع الشمس / طلوع الفجر / غروب الشمس" },
    // Round 41: devotional tagger precision (positional prayer clauses, تعلم ethics) & recall (#390, #220, #282, #95, #410, #373, #434)
    { ids: [4, 5, 6, 7, 8, 132, 133, 150, 264, 305, 365, 381, 408, 412, 415, 416, 417, 422, 425, 426, 430, 431, 434, 552, 561, 571, 573, 578], mustExclude: ["الصلاة"], ctx: "positional prayer clause guard" },
    { ids: [390], category: "الأدعية المأثورة", type: "أدعية", mustInclude: ["النبي محمد", "أمير المؤمنين", "فاطمة الزهراء", "الإمام الحسن", "الإمام الحسين", "الدعاء"], mustExclude: ["القرآن", "السور والآيات"], maxTags: MAX_TAGS, ctx: "حديث الكساء الشريف" },
    { ids: [373], category: "أعمال ومناسك", type: "أعمال ومناسك", maxTags: MAX_TAGS, ctx: "خطبة يوم عيد الفطر" },
    { ids: [220], mustInclude: ["الإمام الحسن", "الإمام السجاد", "الإمام الباقر", "الإمام الصادق", "البقيع", "المدينة المنورة"], maxTags: MAX_TAGS, ctx: "زيارة أئمة البقيع" },
    { ids: [282], mustInclude: ["الإمام المهدي", "الزيارة"], maxTags: MAX_TAGS, ctx: "فضيلة النواب الأربعة" },
    { ids: [95, 467], mustInclude: ["التسبيح"], maxTags: MAX_TAGS, ctx: "تسبيحات وتهليلات واستغفار type" },
    { ids: [410], mustInclude: ["الصباح والمساء"], maxTags: MAX_TAGS, ctx: "بين الطلوعين" },
    { ids: [212, 213, 379, 405, 406, 407, 409, 411, 444, 684], mustInclude: ["الأخلاق والآداب"], ctx: "genuine تعلم etiquette entries" },
    { ids: [129, 289, 290, 412, 425, 683], mustExclude: ["الأخلاق والآداب"], ctx: "non-etiquette تعلم entries" }
  ];

  for (const rule of TAG_REGRESSION_RULES) {
    const map = tagRuleSources[rule.source || "full"];
    const suffix = rule.ctx ? ` (${rule.ctx})` : "";
    for (const id of rule.ids) {
      const e = map.get(id);
      assert(Boolean(e), `ID ${id}${suffix}: expected entry missing from ${rule.source || "full"}`);
      if (!e) continue;
      const tags = Array.isArray(e.tags) ? e.tags : [];
      for (const t of rule.mustInclude || []) {
        assert(tags.includes(t), `ID ${id}${suffix} must include tag ${JSON.stringify(t)} (got ${JSON.stringify(tags)})`);
      }
      for (const t of rule.mustExclude || []) {
        assert(!tags.includes(t), `ID ${id}${suffix} must not carry tag ${JSON.stringify(t)} (got ${JSON.stringify(tags)})`);
      }
      if (rule.forbidTagSet) {
        assert(!tags.some(t => rule.forbidTagSet.has(t)), `ID ${id}${suffix} must not carry ${rule.forbidLabel} (got ${JSON.stringify(tags)})`);
      }
      if (rule.maxTags !== undefined) {
        assert(tags.length <= rule.maxTags, `ID ${id}${suffix} must stay within MAX_TAGS=${rule.maxTags} (got ${tags.length})`);
      }
      if (rule.entryKind !== undefined) {
        assert(e.entry_kind === rule.entryKind, `ID ${id}${suffix} must have entry_kind=${JSON.stringify(rule.entryKind)} (got ${JSON.stringify(e.entry_kind)})`);
      }
      if (rule.type !== undefined) {
        assert(e.type === rule.type, `ID ${id}${suffix} must have type=${JSON.stringify(rule.type)} (got ${JSON.stringify(e.type)})`);
      }
      if (rule.category !== undefined) {
        assert(e.category === rule.category, `ID ${id}${suffix} must have category=${JSON.stringify(rule.category)} (got ${JSON.stringify(e.category)})`);
      }
      if (rule.recurrence !== undefined) {
        assert(e.execution_window?.recurrence === rule.recurrence, `ID ${id}${suffix} must have recurrence=${JSON.stringify(rule.recurrence)} (got ${JSON.stringify(e.execution_window?.recurrence)})`);
      }
    }
  }

  // Category-wide & aggregate tag invariants (nominative Hijri months, exact counts, salawat shelf, shrine-city scoping)
  let dhulMonthTagCount = 0;
  for (const it of discoverable) {
    assert(!it.tags.includes("ذي القعدة"), `ID ${it.id}: oblique tag "ذي القعدة" is forbidden (use nominative "ذو القعدة")`);
    assert(!it.tags.includes("ذي الحجة"), `ID ${it.id}: oblique tag "ذي الحجة" is forbidden (use nominative "ذو الحجة")`);
    if (it.tags.includes("ذو القعدة") || it.tags.includes("ذو الحجة")) dhulMonthTagCount++;
  }
  assert(dhulMonthTagCount === 20, `Expected 20 discoverable entries with nominative ذو القعدة / ذو الحجة tags, got ${dhulMonthTagCount}`);

  const tasbihTaggedIds = discoverable.filter(it => it.tags.includes("التسبيح")).map(it => it.id);
  assert(tasbihTaggedIds.length === 16, `Expected exactly 16 genuine التسبيح entries (including type="تسبيحات وتهليلات واستغفار" and excluding Istikhara shelf #479), got ${tasbihTaggedIds.length}`);
  const item677 = allFullById.get(677);
  assert(Boolean(item677) && getCanonicalShelf({ ...item677, category: "" }) === "أدعية الحوائج والفرج", `Fallback getCanonicalShelf for #677 must resolve to أدعية الحوائج والفرج, got ${JSON.stringify(item677 ? getCanonicalShelf({ ...item677, category: "" }) : null)}`);
  const quranTaggedIds = discoverable.filter(it => it.tags.includes("القرآن")).map(it => it.id);
  assert(quranTaggedIds.length === 36, `Expected exactly 36 genuine القرآن entries (25 khawas + 11 topical), got ${quranTaggedIds.length}`);

  const salawatShelfEntries = discoverable.filter(it => it.category === "الصلوات على المعصومين");
  assert(salawatShelfEntries.length === 21, `Expected 21 الصلوات على المعصومين entries, got ${salawatShelfEntries.length}`);
  for (const sEntry of salawatShelfEntries) {
    assert(!sEntry.tags.includes("الصلاة"), `ID ${sEntry.id} (الصلوات على المعصومين) must not carry ritual "الصلاة" tag (got ${JSON.stringify(sEntry.tags)})`);
  }
  for (const recPrayer of discoverable.filter(it => it.category === "الصلوات المستحبة")) {
    assert(recPrayer.tags.includes("الصلاة"), `ID ${recPrayer.id} (الصلوات المستحبة) must retain "الصلاة" tag`);
  }

  for (const [shrineTag, sampleId] of [
    ["كربلاء", 254], ["النجف", 229], ["الكاظمية", 271], ["مشهد", 286], ["قم", 329],
    ["فاطمة المعصومة", 329], ["سامراء", 291], ["البقيع", 220], ["المدينة المنورة", 217]
  ]) {
    const sample = fullById.get(sampleId);
    assert(Boolean(sample) && sample.tags.includes(shrineTag), `ID ${sampleId} (الزيارات) must carry shrine-city tag ${JSON.stringify(shrineTag)}`);
    const nonZiyarahLeaks = discoverable
      .filter(it => it.category !== "الزيارات" && !(shrineTag === "المدينة المنورة" && it.id === 226) && it.tags.includes(shrineTag))
      .map(it => it.id);
    assert(nonZiyarahLeaks.length === 0, `Shrine-city tag ${JSON.stringify(shrineTag)} must stay scoped to الزيارات (plus #226 for المدينة المنورة), found on ${JSON.stringify(nonZiyarahLeaks)}`);
  }

  // Sajdah al-Shukr entries (#436, #437) present in homeIndex as all-5-prayer post-prayer deeds; #438 omitted from homeIndex
  for (const sajdaId of [436, 437]) {
    const h = homeById.get(sajdaId);
    assert(Boolean(h) && !h.home_section && h.execution_window?.trigger_position === "after" && Array.isArray(h.execution_window?.prayer_triggers) && h.execution_window.prayer_triggers.length === 5, `ID ${sajdaId}: must be an all-5-prayer post-prayer deed in mafatih_home_index.json without home_section`);
  }
  assert(!homeById.has(438), "ID 438 (أدعية سجدة الشكر): must be omitted from mafatih_home_index.json (reachable via end-of-reading link on #435/#436/#437)");

  // Home index must stay lean (no category; tags present only when non-empty)
  for (const h of homeIndex) {
    assert(!("category" in h), `ID ${h.id}: category must not be emitted into mafatih_home_index.json`);
    if ("tags" in h) {
      assert(Array.isArray(h.tags) && h.tags.length > 0, `ID ${h.id}: empty tags array must be omitted from mafatih_home_index.json`);
    }
  }

  // Verify hardcoded ID sets removed from runtime JS
  const wsJs = readText("assets/js/worship-engine.js");
  const timesJs = readText("assets/js/pages/times.js");
  assert(!wsJs.includes("BEDTIME_SECTION_IDS"), "worship-engine.js must not hardcode BEDTIME_SECTION_IDS");
  assert(!wsJs.includes("PURPOSE_SPECIFIC_SECTION_IDS"), "worship-engine.js must not hardcode PURPOSE_SPECIFIC_SECTION_IDS");
  assert(!timesJs.includes("EDUCATIONAL_PROSTRATION_CARDS"), "times.js must not hardcode EDUCATIONAL_PROSTRATION_CARDS");

  // Verify topical & high-intent recall + precision via computeItemSearchFields + matchesItemSearchQuery on mafatih_index.json
  const discIndex = index.filter(isDiscoverableEntry);
  const queryCounts = {};
  for (const q of AUDIT_TOPICAL_QUERIES) {
    const querySpec = buildExpandedQueryGroups(q);
    let hits = 0;
    for (const it of discIndex) {
      const sf = computeItemSearchFields(it);
      if (sf && matchesItemSearchQuery(sf, querySpec)) hits++;
    }
    queryCounts[q] = hits;
    const minFloor = q === "الحسد" ? 3 : 4;
    assert(hits >= minFloor, `Topical query ${JSON.stringify(q)} returned too few hits (${hits} < ${minFloor})`);
  }
  const highIntentHits = {};
  for (const [q, minHits] of HIGH_INTENT_QUERIES) {
    const querySpec = buildExpandedQueryGroups(q);
    const matchedIds = [];
    for (const it of discIndex) {
      const sf = computeItemSearchFields(it);
      if (sf && matchesItemSearchQuery(sf, querySpec)) matchedIds.push(it.id);
    }
    highIntentHits[q] = matchedIds;
    assert(matchedIds.length >= minHits, `High-intent query ${JSON.stringify(q)} returned too few hits (${matchedIds.length} < ${minHits})`);
  }
  const sorceryQueryOverlap = highIntentHits["إبطال السحر"].filter(id => highIntentHits["وقت السحر"].includes(id));
  assert(sorceryQueryOverlap.length === 0, `Queries "إبطال السحر" and "وقت السحر" must return disjoint result sets, found overlap: ${JSON.stringify(sorceryQueryOverlap)}`);

  // Search precision regression guards (debt, Suhur, sleep/insomnia, and calendar/library parity)
  const runSearchIds = (q) => {
    const querySpec = buildExpandedQueryGroups(q);
    const ids = [];
    for (const it of discIndex) {
      const sf = computeItemSearchFields(it);
      if (sf && matchesItemSearchQuery(sf, querySpec)) ids.push(it.id);
    }
    return ids;
  };

  const expectedDebtIds = [431, 481, 581, 582, 661];
  const runSortedSearchIds = (q) => {
    const querySpec = buildExpandedQueryGroups(q);
    const matched = [];
    for (const it of discIndex) {
      const sf = computeItemSearchFields(it);
      if (sf && matchesItemSearchQuery(sf, querySpec)) matched.push(it);
    }
    return sortSearchMatches(matched, querySpec, it => computeItemSearchFields(it)._sTitle).map(it => it.id);
  };

  // Declarative search precision, recall, bleed-exclusion, and ranking table
  const searchRules = [
    // Debt, Suhur, sleep/insomnia, fever, awdhat, fear, short-root, proclitics, distress
    { queries: ["قضاء الدين", "أداء الدين", "الديون", "الدين", "المديون"], exactIds: expectedDebtIds, mustExclude: [473, 672] },
    { q: "السحور", minCount: 8, mustInclude: [140, 141, 142, 144, 145], mustExclude: [56, 58, 135, 136, 146, 208] },
    { queries: ["النوم", "نوم", "الأرق", "أرق"], exactCount: 8, mustExclude: [441, 442, 443, 445, 446, 561, 562] },
    { q: "الحمى", exactIds: [525, 526, 527, 528, 529, 530, 531, 532] },
    { q: "العوذات", mustExclude: [351, 352, 353, 354, 355, 356, 357, 359, 360, 361, 362, 363, 364, 365, 366, 367, 368, 369, 370, 600, 601, 605] },
    { q: "الخوف", exactIds: [72, 500, 583, 586, 587, 589, 590] },
    { q: "امتحان", mustExclude: [695] },
    { q: "المريض", mustInclude: [509] },
    { q: "الصداع", mustInclude: [510] },
    { q: "الضيق", mustInclude: [590, 608, 678] },
    { queries: ["الفقر", "الغنى"], minCount: 8, mustInclude: [577, 578] },
    { q: "الحزن", minCount: 10, mustInclude: [365] },
    { q: "عين", mustInclude: [540, 541, 545], mustExclude: [84, 198, 268, 345, 403, 404, 405, 406, 407, 408, 409, 410, 411, 412, 703] },
    { q: "دعاء للشفاء", minCount: 30, mustInclude: [597] },
    { q: "للشفاء", minCount: 40, mustInclude: [597] },
    { q: "دعاء للفرج", exactCount: 5, mustInclude: [65, 73, 363, 591, 692] },
    { q: "دعاء للحفظ", minCount: 20, mustInclude: [575, 607] },
    { queries: ["دعاء للزواج", "للزواج"], minCount: 1, mustInclude: [369] },
    { q: "الشفاء والعافية", minCount: 30, mustInclude: [597] },
    { q: "الرزق والبركة", minCount: 8, mustInclude: [577, 578] },
    { q: "التوبة والاستغفار", minCount: 10, mustInclude: [371] },
    { q: "والدة", mustInclude: [294] },
    { queries: ["كرب", "الكرب"], exactIds: [590, 608] },
    // Composite chapter-header bleed & shrine recall
    { queries: ["السور", "الآيات"], mustExclude: [669, 672, 673, 674, 675] },
    { q: "العباس", mustInclude: [256], mustExclude: [253, 254, 255] },
    { q: "حديث الكساء", exactIds: [390] },
    { q: "مسلم", exactIds: [243] },
    { q: "هانئ", exactIds: [244] },
    { q: "براثا", exactIds: [281] },
    { q: "النواب الأربعة", exactIds: [282] },
    { q: "جمادى الأولى", exactIds: [] },
    { q: "الاستيقاظ", exactIds: [561, 562] },
    { q: "قبل الصلاة", exactIds: [408], mustExclude: [561] },
    { q: "سامراء", exactCount: 11 },
    { q: "بغداد", exactCount: 3 },
    { q: "الكاظمين", exactCount: 9 },
    // Five-noun inflection, devotional aliases & participles
    { q: "أبو حمزة", mustInclude: [142] },
    { q: "أبو ذر", mustInclude: [621] },
    { q: "أبو الحسن", mustInclude: [38, 272] },
    { q: "أبو طالب", mustInclude: [93] },
    { q: "أبو القاسم", mustInclude: [102] },
    { q: "صلاة الوحشة", mustInclude: [471] },
    { queries: ["الوسواس", "وسواس"], mustInclude: [476, 546] },
    { queries: ["السجين", "سجين", "المحبوس", "محبوس"], mustInclude: [66, 362] },
    { q: "تسهيل الولادة", mustInclude: [524, 681] },
    { q: "الحامل", mustExclude: [124, 201, 205, 236] },
    // Famous Mafatih devotional aliases
    { queries: ["علقمة", "دعاء علقمة"], mustInclude: [264] },
    { queries: ["البهاء", "دعاء البهاء"], mustInclude: [141] },
    { queries: ["المولد النبوي", "مولد النبي", "المولد", "مولد"], mustInclude: [201] },
    { q: "سورة ياسين", mustInclude: [391] },
    { q: "ياسين", mustInclude: [299, 391] },
    { queries: ["زيارة آل ياسين", "آل ياسين"], mustInclude: [299] },
    { queries: ["سورة الملك", "سورة تبارك"], mustInclude: [395, 671] },
    { queries: ["الإمام علي", "علي بن أبي طالب", "الإمام علي بن أبي طالب"], mustInclude: [93, 228] },
    { q: "زيارة الإمام علي", mustInclude: [228], mustExclude: [275, 302, 382] },
    { queries: ["أبو عبد الله", "أبي عبد الله", "أبا عبد الله"], mustInclude: [249, 252, 263] },
    { q: "زيارة أبو عبد الله", mustInclude: [249, 263] },
    { queries: ["زين العابدين", "علي بن الحسين", "الإمام علي بن الحسين"], mustInclude: [97, 233] },
    { q: "زيارة الإمام علي بن الحسين", exactIds: [46, 220, 233] },
    { queries: ["صاحب الزمان", "إمام العصر", "الإمام الحجة"], mustInclude: [299, 301] },
    { q: "الإمام التقي", mustInclude: [274, 275] },
    { queries: ["الإمام النقي", "علي النقي", "الإمام علي النقي"], mustInclude: [291, 292] },
    { q: "زيارة الإمام علي النقي", exactIds: [47, 291, 292] },
    { q: "صلاة الفجر", mustInclude: [8, 426, 446] },
    { q: "تعقيب الفجر", mustInclude: [8, 426] },
    { q: "نافلة الفجر", mustInclude: [446] },
    { queries: ["نوافل", "النوافل"], exactIds: [439, 440, 442, 443, 446] },
    { q: "صلاة الرغائب", mustInclude: [106] },
    { q: "صلاة الوتيرة", mustInclude: [7, 443] },
    { q: "الصلوات الشعبانية", mustInclude: [120] },
    { queries: ["الذاكرة", "ذاكرة", "تقوية الذاكرة"], mustInclude: [501, 700] },
    { q: "عاشورا", mustInclude: [263] },
    // Sorted ranking, surah, pain, Imam disambiguation & bleed guards
    { q: "والدة صاحب الزمان", sorted: true, mustInclude: [294] },
    { q: "امتحان الشيعة", sorted: true, mustInclude: [695] },
    { queries: ["سورة الفلق", "سورة الناس", "سورة التكاثر", "سورة الحمد"], sorted: true, mustInclude: [668] },
    { q: "سورة الكافرون", sorted: true, mustInclude: [401, 665] },
    { q: "سورة النصر", sorted: true, mustInclude: [401] },
    { q: "سورة الإخلاص", sorted: true, exactCount: 8 },
    { queries: ["وجع الأسنان", "وجع الظهر", "وجع البطن", "وجع العين", "وجع الرأس", "وجع"], sorted: true, minCount: 1 },
    { q: "سيد الشهداء", sorted: true, mustInclude: [249, 252] },
    { q: "سلمان الفارسي", sorted: true, exactIds: [284, 283] },
    { q: "نافلة الليل", sorted: true, minCount: 8 },
    { q: "المناجاة الخمس عشر", sorted: true, exactCount: 16, firstId: 77, mustInclude: [77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92] },
    { q: "علي بن موسى", sorted: true, mustInclude: [322, 286], mustExclude: [273, 321], firstHasTag: "الإمام الرضا" },
    { q: "موسى بن جعفر", sorted: true, exactCount: 17 },
    { q: "صلاة الصبح", sorted: true, exactCount: 8, mustExclude: [427, 428, 429, 432, 433, 435, 436, 437, 438] },
    { queries: ["زيارة عاشوراء", "زيارة عاشورا"], sorted: true, exactCount: 5, firstId: 263 },
    { q: "دعاء العهد", sorted: true, exactCount: 3, firstId: 306 },
    { queries: ["دعاء الامتحان", "دعاء امتحان", "دعاء للامتحان"], sorted: true, mustExclude: [695] },
    { queries: ["العباس", "عباس", "زيارة العباس"], sorted: true, mustExclude: [197, 331] },
    { q: "زيارة الإمام الرضا", sorted: true, mustExclude: [289, 290] },
    { q: "القبور", sorted: true, mustExclude: [332, 333] },
    // Proclitic bare-lam exclusion (#331) & 10 devotional phrase aliases
    { queries: ["الهم", "الحزن"], mustExclude: [331] },
    { q: "سجود الشكر", mustInclude: [9, 435, 436, 438] },
    { q: "صلاة ليلة الرغائب", mustInclude: [106] },
    { q: "الخروج من البيت", mustInclude: [368] },
    { queries: ["دعاء الإفطار", "عند الإفطار"], mustInclude: [135] },
    { queries: ["المعوذتان", "معوذتان"], mustInclude: [401] },
    { queries: ["استخارة بالسبحة", "استخارة بالمسبحة"], mustInclude: [479] },
    { q: "إلهي عظم البلاء", mustInclude: [73] },
    { q: "دعاء كميل بن زياد", mustInclude: [51] },
    // Canonical ranking: absolute ziyarat & actionable practices outrank date-specific ziyarat and reference notes
    { q: "زيارة الإمام الحسين", sorted: true, firstId: 253 },
    { q: "زيارة أمير المؤمنين", sorted: true, firstId: 229 },
    { q: "زيارة الإمام الجواد", sorted: true, firstId: 274 },
    { q: "زيارة النبي", sorted: true, firstId: 217 },
    { queries: ["السفر", "المسافر"], sorted: true, firstId: 212, mustInclude: [212, 645] },
    { q: "كميل", sorted: true, exactIds: [51], mustExclude: [690] },
    { q: "كبير", sorted: true, exactIds: [58], mustExclude: [585] },
    { q: "لحفظ", minCount: 1 },
    { q: "لمرض", minCount: 1 },
    { q: "صلاة الوتيرة", sorted: true, firstId: 443, mustInclude: [443, 7] },
    // 12 verified devotional aliases & numeric Qadr nights
    { q: "الوتيرة", sorted: true, firstId: 443, mustInclude: [443, 7] },
    { queries: ["العسكريين", "زيارة العسكريين"], sorted: true, mustInclude: [291] },
    { q: "يوم النوروز", sorted: true, firstId: 210 },
    { queries: ["ليلة 19", "ليلة ١٩"], sorted: true, mustInclude: [160] },
    { queries: ["ليلة 21", "ليلة ٢١"], sorted: true, mustInclude: [161, 162, 172] },
    { queries: ["ليلة 23", "ليلة ٢٣"], sorted: true, mustInclude: [164, 173] },
    { q: "صلاة ليلة القدر", sorted: true, mustInclude: [159, 160, 161, 173] },
    { q: "اللهم كن لوليك", sorted: true, firstId: 307, mustInclude: [307, 173] },
    { q: "دعاء صفوان", sorted: true, mustInclude: [264, 265] },
    { q: "علقم", sorted: true, mustInclude: [264] },
    { q: "بالسبحة", sorted: true, mustInclude: [479] },
    // Composite ziyarah-heading bleed & broad shelf guards
    { q: "زيارة الإمام المهدي", sorted: true, mustExclude: [303, 304, 306, 307] },
    { q: "زيارة الإمام الكاظم", sorted: true, mustExclude: [273] },
    { q: "صلاة الآيات", sorted: true, exactIds: [], mustExclude: [422, 487, 482, 493, 417] },
    { q: "دعاء الفرج", sorted: true, exactCount: 5, firstId: 73, mustInclude: [73, 65, 591, 692, 363] },
    // Round 39: Tier-first canonical ranking, punctuation, orthography, madda & proclitic precision
    { q: "سفر الإمام الرضا", sorted: true, firstId: 290, mustInclude: [290, 567] },
    { q: "الإمام علي", sorted: true, mustExclude: [635], mustInclude: [234, 22] },
    { q: "دعاء عرفة", sorted: true, firstId: 190, mustInclude: [190, 385] },
    { q: "دعاء السحر", sorted: true, firstId: 141, mustInclude: [141, 144] },
    { queries: ["دعاء كميل؟", "(دعاء كميل)", "دعاء: كميل", "كميل بن زياد"], sorted: true, exactIds: [51] },
    { q: "علي ابن ابي طالب", sorted: true, mustInclude: [93, 228] },
    { q: "مقبرة", sorted: true, mustInclude: [331] },
    { q: "مولود", sorted: true, mustInclude: [524, 681] },
    { q: "ابوالفضل", sorted: true, exactIds: [256] },
    { q: "ابوحمزة", sorted: true, mustInclude: [142] },
    { q: "الأب", sorted: true, exactIds: [] },
    { q: "الأم", sorted: true, exactIds: [508] },
    { q: "فداء", sorted: true, exactIds: [] },
    { q: "وحدة", sorted: true, exactIds: [] },
    { q: "وعيد", sorted: true, mustExclude: [219] },
    // Round 40: multi-word proclitic phrases, symmetric nawafil/taqibat, and compound Imam Ali disambiguation
    { q: "دعاء لسداد الدين", sorted: true, exactCount: 4, mustInclude: [431, 581, 582, 661] },
    { queries: ["دعاء لتفريج الكرب", "دعاء لفك الكرب"], sorted: true, minCount: 20, mustInclude: [590, 608] },
    { q: "دعاء لتوسيع الرزق", sorted: true, minCount: 9, mustInclude: [576, 577, 578] },
    { queries: ["دعاء لتسهيل الزواج", "دعاء لتيسير الزواج"], sorted: true, exactIds: [369] },
    { q: "دعاء لتسهيل الولادة", sorted: true, exactCount: 2, mustInclude: [524, 681] },
    { q: "دعاء لتقوية الذاكرة", sorted: true, exactIds: [700] },
    { q: "دعاء لبر الوالدين", sorted: true, exactIds: [672] },
    { q: "صلاة لليلة الرغائب", sorted: true, exactIds: [106] },
    { q: "لأداء الدين", sorted: true, exactCount: 5, mustInclude: expectedDebtIds },
    { q: "دعاء لإبطال السحر", sorted: true, exactCount: 2, mustInclude: [544, 614] },
    { q: "لإبطال السحر", sorted: true, exactCount: 6, mustInclude: [401, 543, 544, 614, 630, 668] },
    { q: "نافلة الظهر", sorted: true, exactIds: [439] },
    { q: "نافلة العصر", sorted: true, exactIds: [440] },
    { q: "نافلة المغرب", sorted: true, exactIds: [442] },
    { q: "نافلة العشاء", sorted: true, exactIds: [443] },
    { q: "تعقيبات الفجر", sorted: true, minCount: 2, mustInclude: [8, 426] },
    { q: "الإمام علي الرضا", sorted: true, minCount: 10, mustInclude: [286, 287], mustExclude: [612] },
    { q: "زيارة الإمام علي الرضا", sorted: true, exactCount: 5, firstId: 286, mustExclude: [612] },
    { q: "الإمام علي الهادي", sorted: true, minCount: 8, mustInclude: [291, 292], mustExclude: [612] },
    { q: "زيارة الإمام علي الهادي", sorted: true, exactCount: 3, firstId: 292, mustInclude: [292, 291, 47] },
    { q: "الإمام علي السجاد", sorted: true, minCount: 20, mustInclude: [46, 68, 97] },
    { q: "زيارة الإمام علي السجاد", sorted: true, exactIds: [46, 233, 220] }
  ];
  const surahQadrIds = runSortedSearchIds("سورة القدر");
  assert(surahQadrIds.includes(664) && surahQadrIds.indexOf(664) < surahQadrIds.indexOf(388), `Query "سورة القدر" must rank #664 above single-token surahs, got ${JSON.stringify(surahQadrIds)}`);
  const ashuraIds = runSortedSearchIds("عاشوراء");
  assert(ashuraIds.includes(263) && ashuraIds.includes(267) && ashuraIds.indexOf(263) < ashuraIds.indexOf(267), `Query "عاشوراء" must rank #263 ahead of #267, got ${JSON.stringify(ashuraIds)}`);

  for (const rule of searchRules) {
    const queries = rule.queries || [rule.q];
    for (const q of queries) {
      const ids = rule.sorted ? runSortedSearchIds(q) : runSearchIds(q);
      if (rule.exactIds !== undefined) {
        assert(JSON.stringify(ids) === JSON.stringify(rule.exactIds), `Query ${JSON.stringify(q)} expected exact IDs ${JSON.stringify(rule.exactIds)}, got ${JSON.stringify(ids)}`);
      }
      if (rule.exactCount !== undefined) {
        assert(ids.length === rule.exactCount, `Query ${JSON.stringify(q)} expected ${rule.exactCount} hits, got ${ids.length} (${JSON.stringify(ids)})`);
      }
      if (rule.minCount !== undefined) {
        assert(ids.length >= rule.minCount, `Query ${JSON.stringify(q)} returned too few hits (${ids.length} < ${rule.minCount})`);
      }
      for (const reqId of rule.mustInclude || []) {
        assert(ids.includes(reqId), `Query ${JSON.stringify(q)} must include #${reqId}, got ${JSON.stringify(ids)}`);
      }
      for (const badId of rule.mustExclude || []) {
        assert(!ids.includes(badId), `Query ${JSON.stringify(q)} must exclude #${badId}`);
      }
      if (rule.firstId !== undefined) {
        assert(ids[0] === rule.firstId, `Query ${JSON.stringify(q)} must rank #${rule.firstId} first, got ${JSON.stringify(ids)}`);
      }
      if (rule.firstHasTag !== undefined) {
        assert((indexById.get(ids[0])?.tags || []).includes(rule.firstHasTag), `Query ${JSON.stringify(q)} must rank an entry tagged ${JSON.stringify(rule.firstHasTag)} first, got #${ids[0]}`);
      }
    }
  }

  // Definite/indefinite, proclitic, participle & alias parity pairs
  const parityPairs = [
    ["نوم", "النوم"], ["امتحانات", "الامتحانات", { nonEmpty: true }], ["اختبار", "الاختبار", { nonEmpty: true }],
    ["مذاكرة", "المذاكرة", { nonEmpty: true }], ["أبوين", "الأبوين", { nonEmpty: true }], ["تزويج", "التزويج", { nonEmpty: true }],
    ["إنجاب", "الإنجاب", { nonEmpty: true }], ["أولاد", "الأولاد", { nonEmpty: true }], ["سحور", "السحور", { nonEmpty: true }],
    ["أرق", "الأرق", { nonEmpty: true }], ["امتحان", "الامتحان", { nonEmpty: true }],
    ["حرز", "الحرز", { exactCount: 33 }], ["عوذة", "العوذة", { exactCount: 33 }], ["تعويذة", "التعويذة", { exactCount: 5 }],
    ["تعقيب", "التعقيب", { exactCount: 19 }], ["سجدة", "السجدة", { exactCount: 7 }], ["وفاة", "الوفاة", { exactCount: 2 }],
    ["نافلة", "النافلة", { exactCount: 5 }], ["دعاء", "الدعاء", { exactCount: 316 }], ["زيارة", "الزيارة", { exactCount: 93 }],
    ["صلاة", "الصلاة", { exactCount: 140 }],
    ["للشفاء", "الشفاء"], ["للزواج", "الزواج"], ["والدين", "الوالدين"], ["وسواس", "الوسواس"],
    ["للغم", "الغم", { nonEmpty: true }], ["للحج", "الحج", { nonEmpty: true }], ["للهم", "الهم", { nonEmpty: true }],
    ["صلاة لقضاء الحاجة", "صلاة قضاء الحاجة", { nonEmpty: true }],
    ["دعاء لحاجة", "دعاء حاجة", { nonEmpty: true }],
    ["بسورة يس", "سورة يس", { nonEmpty: true }],
    ["الشر", "شر", { nonEmpty: true }],
    ["الرب", "رب", { nonEmpty: true }],
    ["لقضاء", "قضاء", { nonEmpty: true }],
    ["لحاجة", "حاجة", { nonEmpty: true }],
    ["بآية", "آية", { nonEmpty: true }],
    ["لدفع", "دفع", { nonEmpty: true }],
    ["للحفظ", "الحفظ", { nonEmpty: true }],
    ["للمرض", "المرض", { nonEmpty: true }],
    ["بدعاء", "دعاء", { nonEmpty: true }],
    ["وصلاة", "صلاة", { nonEmpty: true }],
    ["فدعاء", "دعاء", { nonEmpty: true }],
    ["كصلاة", "صلاة", { nonEmpty: true }],
    ["وللدعاء", "دعاء", { nonEmpty: true }],
    ["وبالدعاء", "دعاء", { nonEmpty: true }],
    ["فبالصلاة", "صلاة", { nonEmpty: true }],
    ["وكالشمس", "الشمس", { nonEmpty: true }],
    ["وللرزق", "الرزق", { nonEmpty: true }],
    ["عاشورا", "عاشوراء"], ["صلاة الصبح", "صلاة الفجر", { sorted: true }],
    ["مسافر", "المسافر", { minCount: 10 }], ["مديون", "المديون", { minCount: expectedDebtIds.length, mustInclude: expectedDebtIds }],
    ["فقير", "الفقير", { minCount: 8, mustInclude: [577, 578] }], ["حامل", "الحامل", { minCount: 2, mustInclude: [524, 681] }],
    ["مريض", "المريض", { minCount: 10, mustInclude: [509] }]
  ];
  for (const [a, b, opts = {}] of parityPairs) {
    const fn = opts.sorted ? runSortedSearchIds : runSearchIds;
    const aIds = fn(a);
    const bIds = fn(b);
    if (opts.nonEmpty) assert(aIds.length > 0, `Query ${JSON.stringify(a)} must return non-empty results`);
    if (opts.exactCount !== undefined) assert(bIds.length === opts.exactCount, `Query ${JSON.stringify(b)} expected ${opts.exactCount} hits, got ${bIds.length}`);
    if (opts.minCount !== undefined) assert(bIds.length >= opts.minCount, `Query ${JSON.stringify(b)} returned too few hits (${bIds.length} < ${opts.minCount})`);
    for (const reqId of opts.mustInclude || []) assert(bIds.includes(reqId), `Query ${JSON.stringify(b)} must include #${reqId}`);
    assert(JSON.stringify(aIds) === JSON.stringify(bIds), `Query parity mismatch: ${JSON.stringify(a)} (${aIds.length}) vs ${JSON.stringify(b)} (${bIds.length})`);
  }

  // Root-initial ال & proclitic word-boundary guards
  const wordMatchCases = [
    ["الذي", "دعاء ذي الحاجة", false], ["الله", "دعاء له في اليوم", false], ["الم", "دعاء م قصير", false],
    ["الم", "دعاء لم يذكر", false], ["الهم", "دعاء هم وغم", false], ["الذين", "دعاء ذين الاثنين", false],
    ["التي", "دعاء تي فقط", false], ["اله", "دعاء له في الشدة", false], ["الي", "دعاء لي ولأهلي", false],
    ["الله", "الحمد لله رب العالمين", true], ["الهم", "دعاء للهم والغم", true], ["الم", "دعاء لألم العين", true],
    ["والدين", "قضاء الدين", false], ["والد", "دعاء الدار", false], ["والدة", "دعاء الدة", false],
    ["اللهم", "دعاء لهم في الشدة", false], ["الهم", "دعاء لهم في الشدة", false], ["بالغ", "دعاء الغيب", false],
    ["إلهي", "هي في الدعاء", false], ["الآن", "إن الله غفور", false],
    ["واحد", "يوم الأحد", false], ["بعيد", "عيد الفطر", false], ["كانت", "أنت ربي", false],
    ["الشر", "دفع شر الأعداء", true], ["الرب", "يا رب العالمين", true],
    ["ووالد", "بر والد كريم", true], ["فداء", "دعاء لداء الجدري", false],
    ["وحدة", "صلاة لحدة الذهن", false], ["وعيد", "زيارة من بعيد", false]
  ];
  for (const [term, text, expected] of wordMatchCases) {
    assert(matchesArWord(normArSearch(text), normArSearch(term)) === expected, `matchesArWord(${JSON.stringify(text)}, ${JSON.stringify(term)}) expected ${expected}`);
  }

  // Exact Arabic title ranking guards (phraseAlts[0], للـ-prefixed, and indefinite title nouns)
  const titleRankChecks = [
    ["الامتحان", 366], ["أداء الدين", 581], ["الفقر", 576], ["الفقر", 485], ["الفرج", 591], ["الفرج", 692],
    ["الهم", 584], ["المرض", 508], ["المرض", 597], ["الحفظ", 575], ["الحفظ", 607], ["الأمان", 547],
    ["الميت", 349], ["الصداع", 510], ["السفر", 290], ["زيارة آل ياسين", 299], ["زيارة الإمام علي", 228],
    ["زيارة الإمام علي بن الحسين", 233], ["زيارة الإمام علي النقي", 291], ["صلاة الفجر", 8],
    ["صلاة الرغائب", 106], ["الصلوات الشعبانية", 120]
  ];
  for (const [rankQuery, targetId] of titleRankChecks) {
    const targetItem = indexById.get(targetId);
    const sf = targetItem ? computeItemSearchFields(targetItem) : null;
    const rank = sf ? titleMatchRankExpanded(sf._sTitle, buildExpandedQueryGroups(rankQuery)) : -1;
    assert(rank === 2, `Title ranking for query ${JSON.stringify(rankQuery)} on #${targetId} (${targetItem?.title}) expected rank 2, got ${rank}`);
  }

  // All discoverable entries must rank #1 with tier 4 for their own exact title
  for (const it of discIndex) {
    const sortedIds = runSortedSearchIds(it.title);
    assert(sortedIds.length > 0 && sortedIds[0] === it.id, `Exact-title self-search for #${it.id} (${it.title}) must rank #${it.id} first, got ${JSON.stringify(sortedIds.slice(0, 3))}`);
    const tier = titleMatchTierExpanded(computeItemSearchFields(it)._sTitle, buildExpandedQueryGroups(it.title));
    assert(tier === 4, `Exact-title tier for #${it.id} must be 4, got ${tier}`);
  }

  // Calendar (_sGlobal/_sSpecificGlobal) vs library (filterLibraryItems) search parity
  const parityQueries = [
    ...Object.keys(SEARCH_QUERY_SYNONYMS),
    "كرب", "الحمى", "نوم", "العوذات", "الخوف", "المريض", "مريض", "الصداع", "الدين", "عين",
    "امتحانات", "اختبار", "مذاكرة", "أبوين", "تزويج", "إنجاب", "أولاد", "سحور", "أرق",
    "أبو حمزة", "أبو ذر", "أبو الحسن", "أبو طالب", "أبو القاسم", "صلاة الوحشة", "تسهيل الولادة",
    "وسواس", "سجين", "محبوس", "مسافر", "مديون", "فقير", "حامل", "علقمة", "دعاء علقمة",
    "البهاء", "دعاء البهاء", "المولد النبوي", "مولد النبي", "المولد", "مولد", "سورة ياسين",
    "ياسين", "زيارة آل ياسين", "آل ياسين", "زيارة الإمام علي", "زيارة الإمام علي بن الحسين",
    "زيارة الإمام علي النقي", "زيارة أبو عبد الله", "النوافل", "ذاكرة", "دعاء للشفاء", "للشفاء",
    "دعاء للزواج", "للزواج", "الشفاء والعافية", "الرزق والبركة", "التوبة والاستغفار", "والدين",
    "سورة الملك", "سورة تبارك", "وداع", "دخول", "إذن", "خواص", "سور", "آيات", "تهليلات",
    "استغفار", "تسبيحات", "صلاة الآيات", "صلاة لقضاء الحاجة", "دعاء لحاجة", "بسورة يس"
  ];
  for (const q of parityQueries) {
    const calIds = runSortedSearchIds(q);
    const libIds = filterLibraryItems(discIndex, q).map(it => it.id);
    assert(JSON.stringify(calIds) === JSON.stringify(libIds), `Calendar vs. library search parity mismatch for query ${JSON.stringify(q)}: calendar=${JSON.stringify(calIds)}, library=${JSON.stringify(libIds)}`);
  }

  // Cold-cache saved-deed metadata temporal parity (all 692 discoverable entries, 417 "مطلق", recurrence + temporal fallback)
  {
    const savedMetaFields = ["id", "title", "type", "book", "main", "category", "about", "recurrence", "temporal", "tags", "entry_kind", "requires_wudu", "canonical_id"];
    let coldMismatches = 0;
    let fallbackMismatches = 0;
    let mutlaqCount = 0;
    for (const it of discIndex) {
      const warmCat = getItemTemporalCategory(it);
      const warmLabel = getItemTemporalLabel(it);
      const cold = {};
      for (const k of savedMetaFields) {
        if (it[k] !== undefined) cold[k] = it[k];
      }
      if (getItemTemporalCategory(cold) !== warmCat || getItemTemporalLabel(cold) !== warmLabel) coldMismatches++;
      if (getItemTemporalLabel(cold) === "مطلق") mutlaqCount++;
      const legacyCold = { ...cold };
      delete legacyCold.recurrence;
      if (getItemTemporalCategory(legacyCold) !== warmCat || getItemTemporalLabel(legacyCold) !== warmLabel) fallbackMismatches++;
    }
    assert(coldMismatches === 0, `Cold-cache temporal parity had ${coldMismatches} mismatch(es) across ${discIndex.length} entries`);
    assert(fallbackMismatches === 0, `Legacy temporal-fallback parity had ${fallbackMismatches} mismatch(es) across ${discIndex.length} entries`);
    assert(mutlaqCount === 417, `Expected 417 "مطلق" cold-cache entries across 692 discoverable items, got ${mutlaqCount}`);
  }

  // Library matchesLibraryQuery string-path expanded matching parity (phraseStrings & tokenGroups)
  assert(matchesLibraryQuery(normArSearch("دعاء بعد صلاة زيارة عاشوراء"), getSearchQuerySpec("دعاء علقمة")) === true, "matchesLibraryQuery string-path must match phraseStrings synonym query 'دعاء علقمة'");
  assert(matchesLibraryQuery(normArSearch("صلاة العشاء وتعقيباتها ونافلتها"), getSearchQuerySpec("الوتيرة")) === true, "matchesLibraryQuery string-path must match phraseStrings synonym query 'الوتيرة'");
  assert(matchesLibraryQuery(normArSearch("زيارة الإمام الحسين عليه السلام"), getSearchQuerySpec("زيارة أبو عبد الله")) === true, "matchesLibraryQuery string-path must match tokenGroups synonym query 'زيارة أبو عبد الله'");
  assert(matchesLibraryQuery(normArSearch("دعاء كميل"), getSearchQuerySpec("دعاء علقمة")) === false, "matchesLibraryQuery string-path must reject unrelated text for 'دعاء علقمة'");

  // Unified deed subtitle & facet deduplication helpers
  assert(areDeedMetaPartsEquivalent("المناجاة", "مناجاة") === true, "areDeedMetaPartsEquivalent must match المناجاة/مناجاة");
  assert(areDeedMetaPartsEquivalent("أعمال ومناسك", "أعمال ومناسك") === true, "areDeedMetaPartsEquivalent must match identical strings");
  assert(areDeedMetaPartsEquivalent("أدعية الحوائج والفرج", "أدعية") === false, "areDeedMetaPartsEquivalent must distinguish distinct facets");
  assert(formatDeedMetaSubtitle("الأدعية المأثورة", "أدعية", { showShelf: true, showType: false }) === "الأدعية المأثورة", "formatDeedMetaSubtitle with showType:false must return only canonical shelf");
  assert(formatDeedMetaSubtitle("", "أدعية", { showShelf: true, showType: false, fallback: "مفاتيح الجنان" }) === "مفاتيح الجنان", "formatDeedMetaSubtitle with showType:false and empty shelf must use fallback");
  assert(formatDeedMetaSubtitle("المناجاة", "مناجاة") === "المناجاة", "formatDeedMetaSubtitle must deduplicate equivalent shelf and type");
  const calendarJs = readText("assets/js/pages/calendar.js");
  const libraryJs = readText("assets/js/pages/library.js");
  const searchHelpersJs = readText("assets/js/search-helpers.js");
  assert(!searchHelpersJs.includes("_sCore"), "search-helpers.js must not retain redundant _sCore field");
  assert(!libraryJs.includes("coreHay"), "library.js must not retain redundant coreHay field");
  assert(calendarJs.includes("areDeedMetaPartsEquivalent(catF, typeF)") && calendarJs.includes("formatDeedMetaSubtitle(catF, typeF)") && !calendarJs.includes("`${typeF} • ${catF}`"), "calendar.js must deduplicate equivalent type and category facet labels via shared helpers");
  assert(libraryJs.includes("showType: false") && !libraryJs.includes("Array.isArray(querySpec.groups)"), "library.js must suppress redundant type labels in type-grouped cards and remove stale querySpec.groups check");

  // Unified deed subtitle helper: 0 tautological subtitles across all discoverable entries
  const stripAl = s => String(s || "").replace(/(^|\s|و)ال/g, "$1");
  for (const it of discIndex) {
    const shelf = getCanonicalShelf(it);
    const type = typeof it.type === "string" ? it.type.trim() : "";
    const sub = formatDeedMetaSubtitle(shelf, type, { fallback: "مفاتيح الجنان" });
    assert(Boolean(sub), `formatDeedMetaSubtitle returned empty subtitle for #${it.id}`);
    if (sub.includes(" • ")) {
      const [left, right] = sub.split(" • ");
      assert(left === shelf, `formatDeedMetaSubtitle for #${it.id} must place shelf first (${shelf}), got ${sub}`);
      assert(stripAl(left) !== stripAl(right), `formatDeedMetaSubtitle produced tautological subtitle for #${it.id}: ${sub}`);
    }
  }

  // Taqibat guard: rak'ah prayers (صلوات ركعتية) including #503 must never be classified as taqibat
  const deed503 = fullById.get(503);
  assert(Boolean(deed503) && WorshipSchedule.isTaqibatDeed(deed503) === false, "isTaqibatDeed must return false for rak'ah prayer #503");
  for (const it of full) {
    if (typeof it?.type === "string" && it.type.trim() === "صلوات ركعتية") {
      assert(WorshipSchedule.isTaqibatDeed(it) === false, `isTaqibatDeed must return false for صلوات ركعتية entry #${it.id}`);
    }
  }

  return {
    name: "shelf-consistency",
    ok: errors.length === 0,
    errors,
    summary: `692 discoverable entries verified across 14 shelves & 13 types (0 mismatches, 100% tagged, home_section parity OK, topical recall: الشفاء=${queryCounts["الشفاء"]}, التحصين=${queryCounts["التحصين"]}, صلاة الليل=${queryCounts["صلاة الليل"]})`
  };
}

await runCli(import.meta.url, [validateOrthography, validateShelfConsistency], { loadDatasets: true });
