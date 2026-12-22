import { HTML_PAGES, runCli, loadCoreDatasets, loadShardedCitations, readJson, readText, walkFiles } from "./lib/load-data.mjs";
import { stripArabicDiacritics } from "./lib/arabic-text.mjs";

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

function checkArabicOrthographyField(location, text, errors, { checkRawSeparators = false, checkStrictMafatih = false, isSurah = false } = {}) {
  if (typeof text !== "string" || !text) return;

  const sbdMatch = text.match(SPACE_BEFORE_DIACRITIC_RE);
  if (sbdMatch) {
    errors.push(`${location}: contains space before combining diacritic`);
  }

  const dvMatch = text.match(DOUBLE_VOWEL_DIACRITIC_RE);
  if (dvMatch) {
    errors.push(`${location}: contains conflicting double vowel/shadda diacritics '${dvMatch[0]}'`);
  }

  const backrefMatch = text.match(DOLLAR_BACKREF_RE);
  if (backrefMatch) {
    errors.push(`${location}: contains literal regex backreference '${backrefMatch[0]}'`);
  }

  const angleMatch = text.match(STRAY_ANGLE_BRACKET_RE);
  if (angleMatch) {
    errors.push(`${location}: contains stray angle bracket '${angleMatch[0]}'`);
  }

  const midDigitMatch = text.match(MID_WORD_ASCII_DIGIT_RE);
  if (midDigitMatch) {
    errors.push(`${location}: contains mid-word ASCII digit '${midDigitMatch[0]}'`);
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

  if (hasUnbalancedGuillemets(text)) {
    errors.push(`${location}: contains unbalanced guillemets («/»)`);
  }

  if (SUKUN_AS_HAMZA_RE.test(text)) {
    errors.push(`${location}: contains Iranian sukun-as-hamza sequence 'لاْ'`);
  }

  if (HAMZA_SHADDA_RE.test(text)) {
    errors.push(`${location}: contains malformed shadda on hamza`);
  }

  if (INITIAL_STANDALONE_HAMZA_RE.test(text)) {
    errors.push(`${location}: contains malformed word-initial standalone hamza`);
  }

  if (MALFORMED_BARI_RE.test(text)) {
    errors.push(`${location}: contains malformed hamza spelling 'بَرَّئٌ'`);
  }

  if (checkStrictMafatih) {
    const punctMatch = text.match(PUNCT_PAREN_SPACING_RE);
    if (punctMatch) {
      errors.push(`${location}: contains punctuation/parenthesis spacing error '${punctMatch[0]}'`);
    }
    if (!isSurah && ALIF_SUKUN_RE.test(text)) {
      errors.push(`${location}: contains malformed bare alif with sukun 'اْ'`);
    }
    const alifShaddaMatch = text.match(BARE_ALIF_SHADDA_RE);
    if (alifShaddaMatch) {
      errors.push(`${location}: contains bare-alif shadda artifact '${alifShaddaMatch[0]}'`);
    }
    const hvMatch = text.match(HAMZA_VOWEL_MISMATCH_RE);
    if (hvMatch) {
      errors.push(`${location}: contains hamza-vowel mismatch '${hvMatch[0].trim()}'`);
    }
    const allahLigMatch = text.match(BROKEN_ALLAH_LIGATURE_RE);
    if (allahLigMatch) {
      errors.push(`${location}: contains broken Allah ligature '${allahLigMatch[0]}'`);
    }
    const invalidVowelMatch = text.match(INVALID_VOWEL_COMBO_RE);
    if (invalidVowelMatch) {
      errors.push(`${location}: contains invalid vowel combination '${invalidVowelMatch[0]}'`);
    }
    const sepConjMatch = text.match(SEPARATED_CONJUNCTION_RE);
    if (sepConjMatch) {
      errors.push(`${location}: contains separated conjunction spacing defect '${sepConjMatch[0].trim()}'`);
    }
    const alTaMatch = text.match(AL_TA_MARBUTA_TYPO_RE);
    if (alTaMatch) {
      errors.push(`${location}: contains وَآلِةِ ta marbuta typo '${alTaMatch[0].trim()}'`);
    }
    const wahidKasraMatch = text.match(SPURIOUS_WAHID_KASRA_RE);
    if (wahidKasraMatch) {
      errors.push(`${location}: contains spurious hamza on واحد '${wahidKasraMatch[0].trim()}'`);
    }
    const cleanForCtx = stripArabicDiacritics(text);
    const wahidCtxMatch = cleanForCtx.match(SPURIOUS_WAHID_CONTEXT_RE);
    if (wahidCtxMatch) {
      errors.push(`${location}: contains context-flagged spurious hamza '${wahidCtxMatch[0].trim()}' (expected واحد)`);
    }
    if (!isSurah) {
      const maddaPhraseMatch = text.match(MISSING_ALIF_MADDA_PHRASE_RE);
      if (maddaPhraseMatch) {
        errors.push(`${location}: contains missing Alif Madda in phrase '${maddaPhraseMatch[0].trim()}'`);
      }
      const misplacedMatch = text.match(MISPLACED_SHADDA_OR_VOWEL_TYPO_RE);
      if (misplacedMatch) {
        errors.push(`${location}: contains dropped hamza or misplaced shadda/vowel typo '${misplacedMatch[0].trim()}'`);
      }
      const splitHamzaMatch = text.match(SPLIT_HAMZA_WORD_RE);
      if (splitHamzaMatch) {
        errors.push(`${location}: contains split hamza word '${splitHamzaMatch[0].trim()}'`);
      }
      const alaAlihMatch = text.match(MISSING_ALIF_MADDA_ALA_ALIH_RE);
      if (alaAlihMatch) {
        errors.push(`${location}: contains missing Alif Madda in '${alaAlihMatch[0].trim()}' (expected وَعَلى آلِهِ)`);
      }
      const narrAstaghfaraMatch = cleanForCtx.match(NARRATIVE_ASTAGHFARA_RE);
      if (narrAstaghfaraMatch) {
        errors.push(`${location}: contains narrative past-tense spurious hamza '${narrAstaghfaraMatch[0].trim()}' (expected استغفر الله)`);
      }
    }
  }

  const splitMatch = text.match(SPLIT_DEVOTIONAL_WORD_RE);
  if (splitMatch) {
    errors.push(`${location}: contains split devotional word '${splitMatch[0].trim()}'`);
  }

  if (STRAY_BRACKET_RE.test(text)) {
    errors.push(`${location}: contains stray manuscript bracket '[' or ']'`);
  }

  for (const rawTok of text.split(/[\s«»"'()\[\]{}،.؛:؟!*\-–—#]+/)) {
    if (!rawTok) continue;
    const tok = rawTok.replace(EDGE_PUNCT_RE, "");
    if (!tok) continue;
    const clean = stripArabicDiacritics(tok);

    if (clean.indexOf("آ") > 0 && !ALLOWED_MID_WORD_MADDA.has(clean)) {
      errors.push(`${location}: contains non-allowlisted mid-word Alif Madda '${tok}'`);
    }

    if (/اء[\u0621-\u064A]/.test(clean) && !ALLOWED_MID_WORD_ALIF_HAMZA.has(clean)) {
      errors.push(`${location}: contains mid-word اء hamza corruption '${tok}'`);
    }

    if (/^(?:[وف])?يا[\u0621-\u064A]{2,}/.test(clean) && !ALLOWED_YA_PREFIX_WORDS.has(clean)) {
      errors.push(`${location}: contains fused يا vocative '${tok}'`);
    }

    if (MID_WORD_TA_MARBUTA_RE.test(clean)) {
      errors.push(`${location}: contains mid-word ta marbuta corruption '${tok}'`);
    }

    if (TA_MARBUTA_AS_HA_TYPO_RE.test(clean)) {
      errors.push(`${location}: contains ه/ة typo '${tok}'`);
    }

    if (FUSED_DEVOTIONAL_TOKEN_RE.test(clean)) {
      errors.push(`${location}: contains fused devotional word '${tok}'`);
    }

    if (MID_WORD_TANWIN_RE.test(tok) && !TRAILING_TANWIN_ALIF_RE.test(tok)) {
      errors.push(`${location}: contains mid-word tanwin (likely fused words) '${tok}'`);
    }

    if (checkStrictMafatih && !isSurah) {
      const restClean = (clean.startsWith("وا") || clean.startsWith("فا")) && !clean.startsWith("وال") && !clean.startsWith("فال") && !VALID_WA_FA_ALIF_WORDS.has(clean)
        ? clean.slice(1)
        : clean;
      if (
        FORBIDDEN_OMITTED_HAMZAT_AL_QAT.has(restClean) &&
        !(restClean === "ارحم" && IMPERATIVE_IRHAM_RE.test(tok) && !/(?:^|\s)ارحم\s+الراحمين/.test(stripArabicDiacritics(text))) &&
        !(restClean === "استغفر" && (/^(?:[وف][\u064B-\u065F]*)?اس\u0652ت\u064Eغ\u0652ف\u064Eر\u064E$/.test(tok) || /فإذا\s+فرغ\s+استغفر\s+الله/.test(stripArabicDiacritics(text))))
      ) {
        errors.push(`${location}: contains unallowlisted omitted hamzat al-qat' token '${tok}'`);
      }
      // Fused أنْ + imperfect verb guard
      if (FUSED_AN_IMPERFECT_RE.test(tok)) {
        const anBase = clean.replace(/^[وف]/, "");
        if (!ALLOWED_AN_SUKUN_WORDS.has(anBase)) {
          errors.push(`${location}: contains fused أنْ + imperfect verb '${tok}'`);
        }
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
      if (/^(?:[وفبكل][\u064B-\u065F]*)?الا[\u064E\u064F]/.test(tok)) {
        errors.push(`${location}: contains omitted hamzat al-qat' after definite article '${tok}'`);
      }
      // Wave 11 PR A1: Generalized non-Surah definite-article guard flagging unvoweled bare alif after ال
      if (/^(?:[وفبكل])?الا[\u0621-\u064A]/.test(clean) && !VALID_WA_FA_ALIF_WORDS.has(clean)) {
        const defStem = clean.replace(/^(?:[وفبكل])?ال/, "");
        const isWaslForm =
          !HAMZAT_QAT_WASL_LOOKALIKES.has(defStem) &&
          (/^است/.test(defStem) || /^ان[\u0621-\u064A]{2,}/.test(defStem) || /^ا[\u0621-\u064A]ت/.test(defStem));
        if (!isWaslForm && !ALLOWED_DEFINITE_WASL_NOUNS.has(defStem)) {
          errors.push(`${location}: contains omitted hamzat al-qat' / madda after definite article ال in '${tok}'`);
        }
      }
      // Wave 12: Six targeted non-Surah orthography regression guards
      if (SPURIOUS_LAM_SHADDA_ALIF_HAMZA_RE.test(tok) && !ALLOWED_LAM_SHADDA_ALIF_HAMZA.has(clean)) {
        errors.push(`${location}: contains spurious lam shadda before alif+hamza '${tok}'`);
      }
      if (SPURIOUS_WAW_YA_SHADDA_HAMZA_RE.test(tok) && !ALLOWED_WAW_YA_SHADDA_HAMZA.has(clean)) {
        errors.push(`${location}: contains spurious waw/ya shadda before hamza '${tok}'`);
      }
      if (IMPERATIVE_HAMZA_IRHAM_TYPO_RE.test(tok) && !/أ[\u064B-\u065F]*ر\u0652?ح[\u064B-\u065F]*م\u064E/.test(tok)) {
        const idxTok = text.indexOf(tok);
        const afterTok = idxTok >= 0 ? stripArabicDiacritics(text.slice(idxTok + tok.length, idxTok + tok.length + 20)).trim() : "";
        if (!afterTok.startsWith("الراحمين")) {
          errors.push(`${location}: contains imperative hamza typo '${tok}' (expected ارْحَمْ / وَارْحَمْ)`);
        }
      }
      if (MISSING_ALIF_MADDA_TOKEN_RE.test(tok)) {
        errors.push(`${location}: contains missing Alif Madda '${tok}'`);
      }
      if (EXTRA_ALIF_BEFORE_HAMZA_RE.test(clean)) {
        errors.push(`${location}: contains spurious extra alif before hamza '${tok}'`);
      }
      if (MID_WORD_DROPPED_HAMZA_FATHA_DAMMA_RE.test(tok)) {
        errors.push(`${location}: contains mid-word dropped hamza on bare alif '${tok}'`);
      }
      if (MID_WORD_DROPPED_HAMZA_KASRA_RE.test(tok) && !ALLOWED_MID_WORD_ALIF_KASRA_RE.test(tok)) {
        errors.push(`${location}: contains mid-word dropped hamza (bare alif+kasra) '${tok}'`);
      }
      // Wave 13: Allowlist-backed spurious hamzat al-wasl guards
      if (SPURIOUS_WASL_ALLAH_RE.test(clean)) {
        errors.push(`${location}: contains spurious hamza on اللهم/الله '${tok}'`);
      }
      if (SPURIOUS_WASL_DEF_ART_RE.test(clean)) {
        errors.push(`${location}: contains spurious hamza on definite article ال '${tok}'`);
      }
      if (SPURIOUS_WASL_IMP_VERB_RE.test(clean)) {
        errors.push(`${location}: contains spurious hamza on hamzat al-wasl verb/imperative '${tok}'`);
      }
      if (SPURIOUS_WASL_FORM8_10_RE.test(clean) && !ALLOWED_FORM4_AL_HAMZA_MASDARS.has(clean)) {
        errors.push(`${location}: contains spurious hamza on Form VIII/X masdar '${tok}'`);
      }
      // Wave 14: Generalized non-Surah morphological guards
      if (FUSED_MA_VERB_OR_ADVERB_RE.test(clean)) {
        errors.push(`${location}: contains fused ما + verb/adverb token '${tok}'`);
      }
      if (DROPPED_HAMZA_MORPH_RE.test(clean)) {
        errors.push(`${location}: contains dropped hamza/letter morphological defect '${tok}'`);
      }
      if (OMITTED_FORM4_AWSI_RE.test(clean)) {
        errors.push(`${location}: contains omitted Form IV hamza '${tok}' (expected وَأَوْسِعْ)`);
      }
      if (SPURIOUS_ITHN_WASL_RE.test(clean)) {
        errors.push(`${location}: contains spurious hamzat al-wasl on الإثن* '${tok}'`);
      }
      // Devotional Accuracy Wave guards
      if (MISSING_QURAN_MADDA_RE.test(clean)) {
        errors.push(`${location}: contains missing Alif Madda on القرآن '${tok}'`);
      }
      if (WRONG_JAA_HAMZA_RE.test(clean)) {
        errors.push(`${location}: contains wrong hamza seat on جاء* '${tok}'`);
      }
      if (FINAL_SHAY_HAMZA_TYPO_RE.test(tok)) {
        errors.push(`${location}: contains malformed final hamza-on-ya after sukun '${tok}' (expected شَيْءٍ/شَيْءٌ)`);
      }
      if (SPURIOUS_YA_SHADDA_FATHA_HAMZA_RE.test(tok) || FINAL_POST_YA_HAMZA_TYPO_RE.test(clean)) {
        errors.push(`${location}: contains malformed post-ya hamza seat or spurious يَّئ '${tok}'`);
      }
      if (ACTIVE_SAALA_MEDIAL_YA_HAMZA_RE.test(tok)) {
        errors.push(`${location}: contains malformed medial hamza-on-ya in active سأل verb '${tok}'`);
      }
      if (FINAL_BURAAU_TYPO_RE.test(clean)) {
        errors.push(`${location}: contains malformed final hamza-on-waw '${tok}' (expected بُرَآءُ)`);
      }
      if (MID_WORD_SUKUN_BEFORE_ALIF_RE.test(tok) || IMPOSSIBLE_KASRA_BEFORE_ALIF_RE.test(tok)) {
        errors.push(`${location}: contains impossible kasra/sukun before alif '${tok}'`);
      }
      if (NON_SURAH_MUQATTAAT_SHADDA_RE.test(tok) && tok.includes("\u0651") && tok !== "حُمَّ") {
        errors.push(`${location}: contains spurious shadda on Muqatta'at '${tok}'`);
      }
      // Wave 18: Final standalone hamza after short fatha/kasra, medial hamza after kasra, archaic صلوة/زكوة/حيوة, and typos
      if (FINAL_STANDALONE_HAMZA_AFTER_SHORT_VOWEL_RE.test(tok)) {
        errors.push(`${location}: contains final standalone hamza after short vowel '${tok}'`);
      }
      if (MEDIAL_HAMZA_AFTER_KASRA_RE.test(tok) && !/^(?:[وف])?[بل]\u0650[أؤ]/.test(tok)) {
        errors.push(`${location}: contains wrong medial hamza seat after kasra '${tok}'`);
      }
      if (ARCHAIC_WAW_ALIF_SPELLING_RE.test(tok)) {
        errors.push(`${location}: contains archaic صلوة/زكوة/حيوة spelling '${tok}' (use صلاة/زكاة/حياة)`);
      }
      if (WAVE18_TYPO_TOKEN_RE.test(tok)) {
        errors.push(`${location}: contains Arabic spelling/diacritic typo '${tok}'`);
      }
      if (/[\u0621-\u064A](?:\u0651|\u064F\u0651?|\u0651\u064F)?و\u064F(?!\u0651)/.test(tok) && !ALLOWED_SHIFTED_WAW_DAMMA_CLEAN.has(clean)) {
        errors.push(`${location}: contains shifted long-vowel damma on وُ '${tok}'`);
      }
      if (/[\u0621-\u064A](?:\u0651|\u0650\u0651?|\u0651\u0650)?ي\u0650(?!\u0651)/.test(tok) && !/[اآ]ي\u0650/.test(tok) && !ALLOWED_SHIFTED_YA_KASRA_CLEAN.has(clean)) {
        errors.push(`${location}: contains shifted long-vowel kasra on يِ '${tok}'`);
      }
      // Wave 19: Generalized non-Surah Arabic & embedded Quranic orthography guards
      if (/^[\u0621-\u064A](?:\u0651|[\u064B-\u0650]\u0651)/.test(tok)) {
        errors.push(`${location}: contains impossible word-initial shadda '${tok}'`);
      }
      if (/^(?:[وفبكل][\u064B-\u0652]?)?ال[\u064B-\u0652]?[أإآءابجحخعغفقكمهوي](?:\u0651|[\u064B-\u0650]\u0651)/.test(tok)) {
        errors.push(`${location}: contains erroneous shadda on moon letter after ال '${tok}'`);
      }
      if (/(?:^|[وفبكل][\u064B-\u0652]?)ال\u0652[تثدذرزسشصضطظلن](?:\u0651|[\u064B-\u0650]\u0651)/.test(tok)) {
        errors.push(`${location}: contains erroneous sukun on ال before sun letter '${tok}'`);
      }
      if (/[\u0621-\u064A]\u0652[\u0621-\u064A](?:\u0651|[\u064B-\u0650]\u0651)/.test(tok)) {
        errors.push(`${location}: contains sukun immediately before shadda '${tok}'`);
      }
      if (/[يتنأ]\u064F?ص\u064E?ل\u0650?ي(?:\u0651|[\u064B-\u0650]\u0651)/.test(tok)) {
        errors.push(`${location}: contains shifted shadda on يُصَلِيَّ/تُصَلِيَّ '${tok}' (expected يُصَلِّيَ/تُصَلِّيَ)`);
      }
      if (/^(?:[وفبكل][\u064B-\u0652]?)?ش\u064E?ي[\u064B-\u0652]?$/.test(tok) || clean === "شي") {
        errors.push(`${location}: contains missing final hamza on شي '${tok}' (expected شَيْء)`);
      }
      if (/\u064Eا\u064B|\u064E\u064Bا/.test(tok)) {
        errors.push(`${location}: contains redundant fatha before tanwin-alif '${tok}'`);
      }
      if (/م\u064E?ل\u064E?اء/.test(tok)) {
        errors.push(`${location}: contains archaic مَلاء spelling '${tok}' (expected مَلَأ)`);
      }
      if (/ق\u0650ي\u064E?م\u064E?ة/.test(tok)) {
        errors.push(`${location}: contains archaic الْقِيمَةِ spelling '${tok}' (expected الْقِيامَةِ)`);
      }
      if (/^(?:[وفبكل])?(?:إبرهيم|ابرهيم|هرون|إسمعيل|اسمعيل|إسحق|اسحق)/.test(clean)) {
        errors.push(`${location}: contains missing-alif archaic prophet spelling '${tok}'`);
      }
      if (/^(?:يَؤُدُهُ|أَخْزَيْتهَ|أمرِكِ|أَعْتَمَدْتُ|وَلْولا|حْرِزُ|دَعَوَتَهُما|بْنِعَلِي|خَيْرَما|سَبَاً|وَلِنَبِّيِكَ)$/.test(tok)) {
        errors.push(`${location}: contains Wave 19 verified Arabic/Quranic defect '${tok}'`);
      }
    }
    // Wave 19 phrase-level guards (embedded Quranic quotation & split/case defects)
    if (/يُوحى\s+إِلَيَّ\s+إِنَّما\s+إِلهُكُمْ|شَرٍّ\s+كُلِّ\s+دابَّةٍ|وَأَ\s+لْحَقَكَ|وَأَ\s+لْحِقْهُ|وَأَوْ\s+سَعَها/.test(text)) {
      errors.push(`${location}: contains Wave 19 verified phrase-level Quranic/boundary/case defect`);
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

    const isSurah = QURANIC_SURAH_IDS.has(id);
    if (isSurah) {
      checkQuranicSurahIntegrity(id, text, errors);
    } else {
      // Wave 18: Global U+06DD rejection & embedded Quranic integrity/diacritic guards on non-Surah entries
      if (text.includes("\u06DD")) {
        errors.push(`data/mafatih_full.json ID ${id}.arabic_text: contains legacy unnumbered verse marker '۝' (U+06DD)`);
      }
      if (EMBEDDED_QURAN_60_4_OMISSION_RE.test(text)) {
        errors.push(`data/mafatih_full.json ID ${id}.arabic_text: embedded Quran 60:4 omits 'كَفَرْنا بِكُمْ'`);
      }
      if (EMBEDDED_QURAN_3_18_OMISSION_RE.test(text)) {
        errors.push(`data/mafatih_full.json ID ${id}.arabic_text: embedded Quran 3:18 omits 'وَ' before 'الْمَلائِكَةُ'`);
      }
      if (EMBEDDED_QURAN_59_21_TO_23_RE.test(text) && !EMBEDDED_QURAN_59_24_MARKER_RE.test(text)) {
        errors.push(`data/mafatih_full.json ID ${id}.arabic_text: embedded Surah al-Hashr 59:21-23 truncates before verse 59:24`);
      }
      const qDiacMatch = text.match(QURANIC_DIACRITIC_DEFECT_RE);
      if (qDiacMatch) {
        errors.push(`data/mafatih_full.json ID ${id}.arabic_text: contains Quranic diacritic/case-ending error '${qDiacMatch[0]}'`);
      }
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
  walkJsonStrings("data/citations/chunk_*.json", citations, errors);
  for (const [idStr, entry] of Object.entries(citations || {})) {
    if (!entry || !Array.isArray(entry.citations)) continue;
    const isSurah = QURANIC_SURAH_IDS.has(Number(idStr));
    for (let i = 0; i < entry.citations.length; i++) {
      const c = entry.citations[i];
      if (!c || typeof c !== "object") continue;
      for (const field of ["narrator", "section", "volume_page", "note"]) {
        if (typeof c[field] === "string") {
          checkArabicOrthographyField(`data/citations/chunk_*.json ID ${idStr}.citations[${i}].${field}`, c[field], errors, {
            checkStrictMafatih: true,
            isSurah
          });
        }
      }
    }
  }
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
      if (EASTERN_ARABIC_DIGIT_RE.test(line) && !/\\u0660|\\u06F0|\[٠-٩\]|٠-٩|۰-۹/.test(line)) {
        errors.push(`${jsRelPath}:${idx + 1}: contains Eastern Arabic/Persian digit in JS UI copy`);
      }
      if (/["']إثنين["']/.test(line)) {
        errors.push(`${jsRelPath}:${idx + 1}: contains spurious hamza 'إثنين' in JS UI copy (use 'اثنين')`);
      }
    }
  }

  return {
    name: "orthography",
    ok: errors.length === 0,
    errors,
    summary: `${full.length} devotional records, 6 runtime JSON groups (including data/citations/chunk_*.json), ${HTML_PAGES.length} HTML pages, and ${jsFiles.length} JS modules clean of Persian/editorial/placeholder/orthography defects`
  };
}

await runCli(import.meta.url, validateOrthography);
