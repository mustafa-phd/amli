import { runCli, loadCoreDatasets, readJson, normalizeArabicCore, stripArabicDiacritics, DETAIL_CHUNK_STEP, DETAIL_CHUNK_COUNT } from "./lib/load-data.mjs";
import { computeVerificationTier, projectCompactCitation } from "./build-timing-catalog.mjs";
import { getVerificationTier } from "../../assets/js/provenance-popover.js";

const VALID_VERIFICATION_STATUSES = new Set([
  "verified",
  "mafatih_only",
  "pending_review"
]);

const VALID_VERIFY_TIERS = new Set([
  "page_verified",
  "source_linked",
  "secondary_verified",
  "secondary_linked",
  "umbrella_linked",
  "mafatih_only",
  "structural_note",
  "pending_review"
]);

const VALID_ENTRY_KINDS = new Set([
  "practice",
  "structural_note",
  "reference_note"
]);

const VALID_NARRATOR_SPECIFICITIES = new Set([
  "specific",
  "generic_umbrella",
  "compiler"
]);

const VALID_SOURCE_TIERS = new Set([
  "primary",
  "secondary",
  "compiler"
]);

const PHASE_A_CORE_DAILY_IDS = new Set([3, 4, 5, 6, 7, 8, 9, 50, 305, 306, 364, 365]);
const PHASE_A_EXPECTED_TIERS = new Map([
  [50, "secondary_verified"],
  [305, "source_linked"]
]);
const EDITORIAL_INTRO_IDS = new Set([2, 216, 402]);
const DAILY_TEMPORAL = "يومي / أوقات اليوم";

// Monotonic CI quality ratchet thresholds (tighten as enrichment waves land; never loosen)
// Wave 10 PR A2: +2 generic_umbrella from reclassifying misclassified compiler/book narrators on IDs 179 & 333
// Wave 11 PR A2: +2 generic_umbrella on ID 328 (unnamed books) and -1 on ID 179 (Prophet attribution) => 480;
// -8 primary-source practice count from reclassifying 9 descriptive fiqh notes to reference_note => 567
// Citation accuracy wave: -1 primary-source practice count from removing spurious misbah_al_mutahajjid on ID 210 (Nawruz) => 567
const MAX_GENERIC_UMBRELLA_CITATIONS = 465;
const MIN_NUMERIC_PAGE_CITATIONS = 26;
const MAX_PROSE_OMITTED_PRIMARY_ENTRIES = 0;
const MAX_UNLINKED_NOTE_BOOK_PAIRS = 0;
const MIN_PRIMARY_SOURCE_PRACTICE_ENTRIES = 567;

// Book-context patterns for all 24 non-compiler classical sources in data/sources_catalog.json
// plus unambiguous author-level attribution patterns used by the prose-to-citation gap validator
const PROSE_BOOK_PATTERNS = [
  { id: "al_kafi", re: /(?:الكليني\s+في\s+الكافي|في\s+كتاب\s+الكافي|في\s+الكافي(?=$|[\s«»"()،.:؛])|عن\s+الكافي(?=$|[\s«»"()،.:؛]))/ },
  { id: "misbah_al_mutahajjid", re: /مصباح\s+المتهجد/ },
  { id: "iqbal_al_amal", re: /اقبال\s+الاعمال|في\s+الاقبال(?=$|[\s«»"()،.:؛])/ },
  { id: "man_la_yahduruhu_al_faqih", re: /من\s+لا\s+يحضره\s+الفقيه/ },
  { id: "al_balad_al_amin", re: /البلد\s+الامين/ },
  { id: "kamil_al_ziyarat", re: /كامل\s+الزيارات/ },
  { id: "tahdhib_al_ahkam", re: /تهذيب\s+الاحكام|في\s+التهذيب(?=$|[\s«»"()،.:؛])/ },
  { id: "al_misbah_kafami", re: /مصباح\s+الكفعمي|جنه\s+الامان|الكفعمي\s+في\s+المصباح/ },
  { id: "al_sahifa_al_sajjadiyya", re: /الصحيفه\s+السجاديه/ },
  { id: "jamal_al_usbu", re: /جمال\s+الاسبوع/ },
  { id: "muhaj_al_daawat", re: /مهج\s+الدعوات/ },
  { id: "uyun_akhbar_al_rida", re: /عيون\s+اخبار\s+الرضا/ },
  { id: "al_mazar_al_kabir", re: /المزار\s+الكبير/ },
  { id: "misbah_al_zair", re: /مصباح\s+الزائر/ },
  { id: "makarim_al_akhlaq", re: /(?:في\s+|كتاب\s+|الطبرسي\s+في\s+)مكارم\s+الاخلاق/ },
  { id: "thawab_al_amal", re: /ثواب\s+الاعمال/ },
  { id: "tibb_al_aimma", re: /طب\s+الائمه/ },
  { id: "al_aman_min_akhtar_al_asfar", re: /الامان\s+من\s+اخطار/ },
  { id: "bihar_al_anwar", re: /(?:بحار\s+الانوار|(?:المجلسي|روي|اورده|نقل|في\s+كتاب)\s+في\s+البحار(?=$|[\s«»"()،.:؛]))/ },
  { id: "zad_al_maad", re: /زاد\s+المعاد/ },
  { id: "tuhfat_al_zair", re: /تحفه\s+الزائر/ },
  { id: "wasail_al_shia", re: /وسائل\s+الشيعه/ },
  { id: "al_sahifa_al_alawiyya", re: /الصحيفه\s+العلويه/ },
  { id: "awalim_al_ulum", re: /عوالم\s+العلوم/ }
];

// Unambiguous author-level prose attributions where any of the author's cataloged books satisfies the link
const PROSE_AUTHOR_PATTERNS = [
  { label: "المجلسي", re: /(?:روي|اورده|نقل|تبعه)\s+(?:العلامه\s+)?المجلسي/, acceptedIds: ["bihar_al_anwar", "zad_al_maad", "tuhfat_al_zair"] },
  { label: "ابن طاووس", re: /(?:قال|رواه|اورده|نقل)\s+(?:السيد\s+)?ابن\s+طاووس/, acceptedIds: ["iqbal_al_amal", "jamal_al_usbu", "muhaj_al_daawat", "misbah_al_zair", "al_aman_min_akhtar_al_asfar"] },
  { label: "الكفعمي", re: /(?:قال|رواه|اورده)\s+(?:الشيخ\s+)?الكفعمي/, acceptedIds: ["al_balad_al_amin", "al_misbah_kafami"] }
];

// All 24 non-compiler books scanned inside citations[].note regardless of whether a primary source is already linked
const NOTE_BOOK_PATTERNS = [
  { id: "al_kafi", re: /الكافي/ },
  { id: "misbah_al_mutahajjid", re: /مصباح\s+المتهجد/ },
  { id: "iqbal_al_amal", re: /اقبال\s+الاعمال|الاقبال/ },
  { id: "man_la_yahduruhu_al_faqih", re: /من\s+لا\s+يحضره\s+الفقيه|الفقيه/ },
  { id: "al_balad_al_amin", re: /البلد\s+الامين/ },
  { id: "kamil_al_ziyarat", re: /كامل\s+الزيارات/ },
  { id: "tahdhib_al_ahkam", re: /تهذيب\s+الاحكام|التهذيب/ },
  { id: "al_misbah_kafami", re: /مصباح\s+الكفعمي|جنه\s+الامان|الكفعمي[\s\S]{0,40}المصباح|البلد\s+الامين\s+والمصباح|في\s+المصباح(?=$|[\s«»"()،.:؛])/ },
  { id: "al_sahifa_al_sajjadiyya", re: /الصحيفه\s+السجاديه/ },
  { id: "jamal_al_usbu", re: /جمال\s+الاسبوع/ },
  { id: "muhaj_al_daawat", re: /مهج\s+الدعوات/ },
  { id: "uyun_akhbar_al_rida", re: /عيون\s+اخبار\s+الرضا/ },
  { id: "al_mazar_al_kabir", re: /المزار\s+الكبير/ },
  { id: "misbah_al_zair", re: /مصباح\s+الزائر/ },
  { id: "makarim_al_akhlaq", re: /مكارم\s+الاخلاق/ },
  { id: "thawab_al_amal", re: /ثواب\s+الاعمال/ },
  { id: "tibb_al_aimma", re: /طب\s+الائمه/ },
  { id: "al_aman_min_akhtar_al_asfar", re: /الامان\s+من\s+اخطار/ },
  { id: "bihar_al_anwar", re: /بحار\s+الانوار|البحار/ },
  { id: "zad_al_maad", re: /زاد\s+المعاد/ },
  { id: "tuhfat_al_zair", re: /تحفه\s+الزائر/ },
  { id: "wasail_al_shia", re: /وسائل\s+الشيعه/ },
  { id: "al_sahifa_al_alawiyya", re: /الصحيفه\s+العلويه/ },
  { id: "awalim_al_ulum", re: /عوالم\s+العلوم/ }
];

// Author-level cross-checks for cataloged classical scholars mentioned in citations[].note
const NOTE_AUTHOR_PATTERNS = [
  {
    label: "الصدوق",
    re: /(?:الشيخ\s+)?الصدوق/,
    uncatalogedBookRe: /(?:الشيخ\s+)?الصدوق\s+في\s+(?:الامالي|كمال\s+الدين|الخصال|التوحيد|معاني\s+الاخبار|علل\s+الشرائع|المقنع|الهدايه)/,
    acceptedIds: ["man_la_yahduruhu_al_faqih", "uyun_akhbar_al_rida", "thawab_al_amal"]
  },
  { label: "ابن قولويه", re: /ابن\s+قولويه/, acceptedIds: ["kamil_al_ziyarat"] },
  { label: "الطوسي", re: /(?:الشيخ\s+)?الطوسي/, acceptedIds: ["misbah_al_mutahajjid", "tahdhib_al_ahkam"] },
  { label: "الكفعمي", re: /(?:الشيخ\s+)?الكفعمي/, acceptedIds: ["al_balad_al_amin", "al_misbah_kafami"] }
];

// Post-classical historical markers (1000+ AH / Safavid era) incompatible with 4th-century primary hadith books on reference_note entries
const POST_CLASSICAL_REFERENCE_MARKER_RE = /(?:(?:10|11|12|13)\d{2}|الشاه\s+عباس|شاه\s+عباس|الصفوي)/;

// Primary-source claims forbidden inside notes of secondary-only entries
const SECONDARY_PRIMARY_CLAIM_RE = /(?:المصادر\s+الحديثيه\s+الاوليه|مصادر\s+حديثيه\s+اوليه|المصدر\s+الحديثي\s+الاولي)/;
const BAQIYAT_BOILERPLATE_MAFATIH_NOTE_RE = /كما\s+أشار\s+إليه\s+التوثيق\s+المرجعي\s+في\s+مفاتيح\s+الجنان/;
const OPENING_MUSA_AL_KADHIM_RE = /^روي\s+عن\s+(?:ابي\s+الحسن\s+)?(?:الامام\s+)?موسي\s+بن\s+جعفر/;
const OPENING_ARABIC_EXPLICIT_NARRATOR_RE = /(?:^|[\n،.:])\s*(?:و)?(?:روي|روي\s+بسند\s+معتبر|الماثوره|المنقوله|الماثور)\s+عن\s+(?:رسول\s+الله|النبي\s+(?:الاكرم|محمد|صلي)|امير\s+المومنين|الامام\s+(?:علي\s+بن\s+ابي\s+طالب|الحسن\s+المجتبي|الحسين(?:\s+بن\s+علي)?|الصادق|جعفر(?:\s+بن\s+محمد)?\s+الصادق|الباقر|محمد(?:\s+بن\s+علي)?\s+الباقر|السجاد|علي\s+بن\s+الحسين|زين\s+العابدين|الرضا|علي(?:\s+بن\s+موسي)?\s+الرضا|موسي\s+بن\s+جعفر|الكاظم|موسي\s+الكاظم|(?:محمد\s+)?الجواد|(?:علي\s+)?الهادي|(?:الحسن\s+)?العسكري|(?:محمد\s+)?المهدي))|دعاء\s+[\u0621-\u064A\s]{0,30}الماثور\s+عن\s+(?:النبي|رسول\s+الله)/;
const EXPLICIT_SINGLE_NARRATOR_PROBES = [
  { key: "prophet", re: /(?:(?:^|[\n،.:])\s*(?:و)?(?:روي|ورد)|دعاء\s+[\u0621-\u064A\s]{0,30}الماثور|^دعاء)\s+عن\s+(?:رسول\s+الله|النبي\s+(?:الاكرم|محمد|صلي))/, expectRe: /(?:النبي|رسول\s+الله)/, label: "Prophet (PBUH)" },
  { key: "ali", re: /(?:^|[\n،.:])\s*(?:و)?(?:روي|ورد)\s+عن\s+(?:امير\s+المومنين|الامام\s+علي\s+بن\s+ابي\s+طالب)/, expectRe: /(?:امير\s+المومنين|علي\s+بن\s+ابي\s+طالب)/, label: "Imam Ali (AS)" },
  { key: "fatimah", re: /(?:^|[\n،.:])\s*(?:و)?(?:روي|ورد)\s+عن\s+(?:السيده\s+)?(?:فاطمه\s+الزهراء|الزهراء)/, expectRe: /(?:فاطمه|الزهراء)/, label: "Lady Fatimah (AS)" },
  { key: "hasan", re: /(?:^|[\n،.:])\s*(?:و)?(?:روي|ورد)\s+عن\s+الامام\s+الحسن\s+(?:المجتبي|بن\s+علي)/, expectRe: /(?:الحسن\s+المجتبي|الحسن\s+بن\s+علي)/, label: "Imam al-Hasan (AS)" },
  { key: "husayn", re: /(?:^|[\n،.:])\s*(?:و)?(?:روي|ورد)\s+عن\s+الامام\s+الحسين(?:\s+بن\s+علي)?/, expectRe: /(?:الحسين|ابي\s+عبد\s+الله\s+الحسين)/, label: "Imam al-Husayn (AS)" },
  { key: "sajjad", re: /(?:روي\s+عبد\s+الله\s+بن\s+عطاء\s+انه\s+خرج\s+مع\s+الامام\s+علي\s+بن\s+الحسين|(?:^|[\n،.:])\s*(?:و)?(?:روي|ورد)\s+عن\s+الامام\s+(?:السجاد|زين\s+العابدين|علي\s+بن\s+الحسين))/, expectRe: /(?:السجاد|زين\s+العابدين|علي\s+بن\s+الحسين)/, label: "Imam al-Sajjad (AS)" },
  { key: "baqir", re: /(?:^|[\n،.:])\s*(?:و)?(?:روي|ورد)\s+عن\s+(?:الامام\s+)?(?:محمد\s+)?الباقر/, expectRe: /(?:الباقر|محمد\s+بن\s+علي)/, label: "Imam al-Baqir (AS)" },
  { key: "sadiq", re: /(?:^|[\n،.:])\s*(?:و)?(?:روي|ورد|بسند\s+معتبر)\s+عن\s+(?:الامام\s+)?(?:جعفر\s+)?الصادق/, expectRe: /(?:الصادق|جعفر)/, label: "Imam al-Sadiq (AS)" },
  { key: "kadhim", re: /(?:^|[\n،.:])\s*(?:و)?(?:روي|ورد)\s+عن\s+(?:الامام\s+)?(?:موسي\s+بن\s+جعفر|موسي\s+الكاظم|الكاظم)/, expectRe: /(?:الكاظم|موسي\s+بن\s+جعفر)/, label: "Imam al-Kadhim (AS)" },
  { key: "rida", re: /(?:الماثوره|روي|ورد)\s+عن\s+(?:الامام\s+)?(?:علي\s+)?الرضا/, expectRe: /(?:الرضا|علي\s+بن\s+موسي)/, label: "Imam al-Rida (AS)" },
  { key: "jawad", re: /(?:^|[\n،.:])\s*(?:و)?(?:روي|ورد)\s+عن\s+الامام\s+(?:محمد\s+)?الجواد/, expectRe: /(?:الجواد|محمد\s+بن\s+علي\s+الجواد)/, label: "Imam al-Jawad (AS)" },
  { key: "hadi", re: /(?:^|[\n،.:])\s*(?:و)?(?:روي|ورد)\s+عن\s+الامام\s+(?:علي\s+)?الهادي/, expectRe: /(?:الهادي|علي\s+بن\s+محمد\s+الهادي)/, label: "Imam al-Hadi (AS)" },
  { key: "askari", re: /(?:^|[\n،.:])\s*(?:و)?(?:روي|ورد)\s+عن\s+الامام\s+(?:الحسن\s+)?العسكري/, expectRe: /(?:العسكري|الحسن\s+بن\s+علي\s+العسكري)/, label: "Imam al-Askari (AS)" },
  { key: "mahdi", re: /(?:^|[\n،.:])\s*(?:و)?(?:روي|ورد)\s+عن\s+(?:الامام\s+المهدي|صاحب\s+الزمان|مولانا\s+القائم)/, expectRe: /(?:المهدي|صاحب\s+الزمان|الحجه|القائم)/, label: "Imam al-Mahdi (AJ)" }
];

// Classical transmitter death years (AH) vs narrated Infallible death years (AH) for chronological بإسناده checks
const CLASSICAL_TRANSMITTER_DEATH_YEARS = [
  { label: "محمد بن عثمان العمري", re: /محمد\s+بن\s+عثمان\s+العمري/, deathYear: 305 },
  { label: "ابن خالويه", re: /ابن\s+خالويه/, deathYear: 370 },
  { label: "محمد بن علي بن أبي قرة", re: /ابن\s+ابي\s+قره/, deathYear: 380 },
  { label: "الشيخ الصدوق", re: /(?:الشيخ\s+)?الصدوق/, deathYear: 381 },
  { label: "الشيخ المفيد", re: /(?:الشيخ\s+)?المفيد/, deathYear: 413 },
  { label: "الشيخ الطوسي", re: /(?:الشيخ\s+)?الطوسي/, deathYear: 460 },
  { label: "السيد ابن طاووس", re: /ابن\s+طاووس/, deathYear: 664 }
];
const INFALLIBLE_DEATH_YEARS = [
  { label: "النبي صلى الله عليه وآله", re: /(?:رسول\s+الله|النبي)/, deathYear: 11 },
  { label: "أمير المؤمنين عليه السلام", re: /(?:امير\s+المومنين|علي\s+بن\s+ابي\s+طالب)/, deathYear: 40 },
  { label: "الإمام الحسن عليه السلام", re: /الحسن\s+(?:المجتبي|بن\s+علي(?!\s+العسكري))/, deathYear: 50 },
  { label: "الإمام الحسين عليه السلام", re: /الحسين\s+بن\s+علي|الامام\s+الحسين/, deathYear: 61 },
  { label: "الإمام السجاد عليه السلام", re: /(?:السجاد|زين\s+العابدين|علي\s+بن\s+الحسين)/, deathYear: 95 },
  { label: "الإمام الباقر عليه السلام", re: /(?:الباقر|محمد\s+بن\s+علي\s+الباقر)/, deathYear: 114 },
  { label: "الإمام الصادق عليه السلام", re: /(?:الصادق|جعفر\s+بن\s+محمد)/, deathYear: 148 },
  { label: "الإمام الكاظم عليه السلام", re: /(?:الكاظم|موسي\s+بن\s+جعفر)/, deathYear: 183 },
  { label: "الإمام الرضا عليه السلام", re: /(?:الرضا|علي\s+بن\s+موسي)/, deathYear: 203 },
  { label: "الإمام الجواد عليه السلام", re: /الجواد/, deathYear: 220 },
  { label: "الإمام الهادي عليه السلام", re: /الهادي/, deathYear: 254 }
];
const CHRONOLOGICAL_ISNAD_GAP_YEARS = 50;

// Subject Imam birth years (AH) for Imam-to-Imam chronological anachronism checks on ziyarat/salawat
const SUBJECT_IMAM_BIRTH_YEARS = [
  { label: "الإمام الجواد عليه السلام", re: /(?:زياره|صلوات\s+علي)\s+.*(?:الجواد|التقي)/, birthYear: 195 },
  { label: "الإمام الهادي عليه السلام", re: /(?:زياره|صلوات\s+علي)\s+.*(?:الهادي|النقي)/, birthYear: 212 },
  { label: "الإمام العسكري عليه السلام", re: /(?:زياره|صلوات\s+علي)\s+.*العسكري/, birthYear: 232 },
  { label: "الإمام المهدي عجل الله فرجه", re: /(?:زياره|صلوات\s+علي)\s+.*(?:صاحب\s+الزمان|المهدي|الحجه\s+القائم|ولي\s+العصر)/, birthYear: 255 }
];

// Book-division rules blocking non-existent or misattributed divisions on classical sources
const SOURCE_FORBIDDEN_DIVISION_RULES = new Map([
  ["man_la_yahduruhu_al_faqih", [{ re: /كتاب\s+المزار/, expected: "كتاب الحج" }]],
  [
    "al_kafi",
    [
      { re: /كتاب\s+الدعاء\s+والعبادات/, expected: "كتاب الدعاء أو كتاب فضل القرآن أو كتاب الروضة" },
      { re: /(?:^|—\s*)الفصل\s+/, expected: "اسم كتاب حقيقي من الكافي دون عناوين فصول الباقيات الصالحات" }
    ]
  ],
  ["tahdhib_al_ahkam", [{ re: /كتاب\s+المزار\s+وأبواب\s+العبادات/, expected: "كتاب المزار" }]],
  ["bihar_al_anwar", [{ re: /كتاب\s+الدعاء\s+والزيارات/, expected: "كتاب الدعاء أو كتاب المزار أو كتاب التاريخ" }]]
]);

// Bihar al-Anwar (Mu'assasat al-Wafa Beirut edition) numeric volume-to-division range guards
const BIHAR_VOLUME_DIVISION_RULES = [
  { minVol: 79, maxVol: 88, expectedRe: /كتاب\s+الصلاة/, expectedLabel: "كتاب الصلاة" },
  { minVol: 90, maxVol: 95, expectedRe: /كتاب\s+الدعاء/, expectedLabel: "كتاب الدعاء" },
  { minVol: 97, maxVol: 100, expectedRe: /كتاب\s+المزار/, expectedLabel: "كتاب المزار" }
];

// Explicit parenthesized book-division patterns in citations[0].note that sibling citations must not contradict
const NOTE_EXPLICIT_DIVISION_PROBES = [
  { sourceId: "al_kafi", noteRe: /الكافي\s*\(\s*كتاب\s+فضل\s+القرآن\s*\)/, expectedSectionRe: /كتاب\s+فضل\s+القرآن/, label: "كتاب فضل القرآن" }
];

// Verbatim devotional opening guard for reference_note and biographical/geographical mafatih_only notes
const DEVOTIONAL_OPENING_FORMULA_RE = /^(?:بسم\s+الله\s+الرحمن\s+الرحيم\s+)?(?:اللهم|الهي|يا\s+[\u0621-\u064A]|سبحان\s+[\u0621-\u064A]|اشهد\s+انك|السلام\s+عليك|السلام\s+على)/;
const BIOGRAPHICAL_OR_GEO_NOTE_RE = /(?:عرض\s+تاريخي\s+وجغرافي|ترجمه\s+موجزه\s+من\s+تحرير)/;

// Unnamed manuscript / vague book / compiler-only attributions that must not be tagged narrator_specificity: "specific"
const UNNAMED_MANUSCRIPT_NARRATOR_RE = /(?:بعض\s+(?:النسخ|كتب|المؤلفات|المخطوطات|الأصحاب)|نسخة\s+قديمة|نسخة\s+المنهج|مخطوط(?:ة|ات)?\s+(?:غير|قديمة|مجهول)|مروي\s+في\s+.*نسخة|منقول\s+عن\s+(?:السيد|الشيخ|العلامة)[^،.]+في\s+|مروي\s+في\s+مواعظ|(?:عن\s+)?كتب\s+(?:المزار|الأدعية|الزيارات|الحديث)\s+المعتبرة)/;

const DIRECT_ATTRIBUTION_TITLE_PREFIX_RE = /^(?:دعاء|صلاة|حرز|حجاب|تعويذ|مناجاة|عوذة|تسبيح|توسل|استغاثة|قنوت|استخارة|خطبة|وصية)\s+/;
const PROPHET_OR_IMAM_ATTRIBUTION_RE = /(?:رسول الله|النبي\s+(?:الأكرم|محمد|صلى)|أمير المؤمنين|فاطمة|الزهراء|الإمام|مولانا القائم|صاحب الزمان|الحجة|المهدي)/;
const FADILA_DIRECT_NARRATION_RE = /(?:روي|روى|رواه|ورد|نقل|مروي)\s+(?:عن\s+)?(?:رسول الله|النبي\s+(?:الأكرم|محمد|صلى)|أمير المؤمنين|فاطمة|الزهراء|الإمام|مولانا القائم|صاحب الزمان|الحجة|المهدي)/;

function hasDirectProphetOrImamTitleAttribution(title) {
  if (typeof title !== "string" || !title.trim()) return false;
  const cleanTitle = stripArabicDiacritics(title, { stripTatweel: true }).trim();
  return (
    DIRECT_ATTRIBUTION_TITLE_PREFIX_RE.test(cleanTitle) &&
    PROPHET_OR_IMAM_ATTRIBUTION_RE.test(cleanTitle)
  );
}

function hasDirectProphetOrImamFadilaAttribution(fadila) {
  if (typeof fadila !== "string" || !fadila.trim()) return false;
  const cleanFadila = stripArabicDiacritics(fadila, { stripTatweel: true }).trim();
  return FADILA_DIRECT_NARRATION_RE.test(cleanFadila);
}

export function validateCitations(datasets) {
  const errors = [];
  const { full, sources, citations } = datasets ?? loadCoreDatasets();

  if (!Array.isArray(sources) || sources.length === 0) {
    errors.push("data/sources_catalog.json must be a non-empty array");
    return { name: "citations", ok: false, errors, summary: "invalid sources_catalog.json" };
  }
  if (!citations || typeof citations !== "object" || Array.isArray(citations)) {
    errors.push("Embedded citations in data/details/chunk_*.json must form a JSON object");
    return { name: "citations", ok: false, errors, summary: "invalid embedded citations" };
  }

  const sourceById = new Map();
  for (let i = 0; i < sources.length; i++) {
    const src = sources[i];
    if (!src || typeof src !== "object") {
      errors.push(`sources_catalog.json[${i}]: entry must be an object`);
      continue;
    }
    for (const field of ["source_id", "book_title", "author", "edition"]) {
      if (typeof src[field] !== "string" || !src[field].trim()) {
        errors.push(`sources_catalog.json[${i}] (${src.source_id ?? "unknown"}): missing or empty '${field}'`);
      }
    }
    if (!VALID_SOURCE_TIERS.has(src.source_tier)) {
      errors.push(`sources_catalog.json[${i}] (${src.source_id ?? "unknown"}): invalid or missing 'source_tier' ${JSON.stringify(src.source_tier)}`);
    }
    if (sourceById.has(src.source_id)) {
      errors.push(`sources_catalog.json duplicate source_id: ${src.source_id}`);
    }
    sourceById.set(src.source_id, src);
  }

  const fullById = new Map(full.map(item => [String(item.id), item]));
  let totalCitations = 0;
  let genericUmbrellaCount = 0;
  let numericPageCount = 0;
  let unpaginatedCitationCount = 0;
  let umbrellaLinkedPracticeCount = 0;
  let secondaryLinkedPracticeCount = 0;
  let primarySourcePracticeCount = 0;
  let proseOmittedPrimaryCount = 0;
  let unlinkedNoteBookPairs = 0;

  for (const item of full) {
    const idStr = String(item.id);
    if (!VALID_ENTRY_KINDS.has(item.entry_kind)) {
      errors.push(`ID ${idStr}: invalid entry_kind ${JSON.stringify(item.entry_kind)}`);
    }
    const chunkPath = `data/details/chunk_${Math.floor(item.id / DETAIL_CHUNK_STEP)}.json`;
    const entry = citations[idStr];
    if (!entry || typeof entry !== "object") {
      errors.push(`ID ${idStr}: missing from ${chunkPath}`);
      continue;
    }

    if (!VALID_VERIFICATION_STATUSES.has(item.verification_status)) {
      errors.push(`ID ${idStr}: invalid verification_status in mafatih_full.json: ${JSON.stringify(item.verification_status)}`);
    }
    if (!VALID_VERIFICATION_STATUSES.has(entry.verification_status)) {
      errors.push(`ID ${idStr}: invalid verification_status in ${chunkPath}: ${JSON.stringify(entry.verification_status)}`);
    }
    if (entry.verification_status !== item.verification_status) {
      errors.push(`ID ${idStr}: verification_status diverges (${item.verification_status} vs ${entry.verification_status})`);
    }

    const fullCits = Array.isArray(item.citations) ? item.citations : [];
    const byIdCits = Array.isArray(entry.citations) ? entry.citations : null;
    if (!byIdCits) {
      errors.push(`ID ${idStr}: ${chunkPath} entry missing citations array`);
      continue;
    }
    if (fullCits.length !== byIdCits.length) {
      errors.push(`ID ${idStr}: citations count diverges (${fullCits.length} in mafatih_full.json vs ${byIdCits.length} in ${chunkPath})`);
      continue;
    }

    const isStructuralIntro = item.entry_kind === "structural_note";
    const expectedTier = computeVerificationTier(
      entry.verification_status,
      byIdCits,
      isStructuralIntro,
      sourceById
    );
    const runtimeTier = getVerificationTier(
      entry.verification_status,
      byIdCits,
      isStructuralIntro,
      sourceById
    );
    if (!VALID_VERIFY_TIERS.has(item.verification_tier)) {
      errors.push(`ID ${idStr}: invalid verification_tier ${JSON.stringify(item.verification_tier)}`);
    }
    if (expectedTier !== runtimeTier) {
      errors.push(`ID ${idStr}: build-to-runtime verification_tier mismatch (sync=${JSON.stringify(expectedTier)} vs core-app=${JSON.stringify(runtimeTier)})`);
    }
    if (item.verification_tier !== expectedTier) {
      errors.push(`ID ${idStr}: verification_tier diverges (stored ${JSON.stringify(item.verification_tier)} vs expected ${JSON.stringify(expectedTier)})`);
    }

    const isDaily = item.temporal === DAILY_TEMPORAL;
    const hasTitleAttribution = hasDirectProphetOrImamTitleAttribution(item.title);
    const hasFadilaAttribution = hasDirectProphetOrImamFadilaAttribution(item.fadila);
    const fullArabicNorm = normalizeArabicCore((item.arabic_text || "").trim());
    const hasOpeningArabicAttribution = item.entry_kind === "practice" && OPENING_ARABIC_EXPLICIT_NARRATOR_RE.test(fullArabicNorm);

    // Devotional-opening guard: verbatim prayer/tasbih/ziyarah openings cannot be reference_note or biographical/geographical mafatih_only notes
    if (DEVOTIONAL_OPENING_FORMULA_RE.test(fullArabicNorm)) {
      if (item.entry_kind === "reference_note" && !/وقد\s+وردت\s+الروايات/.test(fullArabicNorm)) {
        errors.push(`ID ${idStr}: verbatim devotional opening must not be classified as entry_kind='reference_note'`);
      }
      for (let ci = 0; ci < byIdCits.length; ci++) {
        const cNoteNorm = normalizeArabicCore(byIdCits[ci]?.note || "");
        if (byIdCits[ci]?.source_id === "mafatih_al_jinan" && BIOGRAPHICAL_OR_GEO_NOTE_RE.test(cNoteNorm)) {
          errors.push(`ID ${idStr} citation[${ci}]: verbatim devotional opening contradicts biographical/geographical mafatih_only note`);
        }
      }
    }
    if (item.entry_kind === "practice") {
      if (item.verification_tier === "umbrella_linked") umbrellaLinkedPracticeCount++;
      if (item.verification_tier === "secondary_linked") secondaryLinkedPracticeCount++;
    }

    if (isDaily && byIdCits.length === 0) {
      errors.push(`ID ${idStr}: daily practice must not have an empty citations array`);
    }
    if (EDITORIAL_INTRO_IDS.has(item.id) && byIdCits.length === 0) {
      errors.push(`ID ${idStr}: editorial introduction must include explicit provenance citation`);
    }
    if (PHASE_A_CORE_DAILY_IDS.has(item.id)) {
      if (item.verification_status !== "verified") {
        errors.push(`ID ${idStr}: core daily practice must have verification_status 'verified'`);
      }
      const expectedCoreTier = PHASE_A_EXPECTED_TIERS.get(item.id) ?? "page_verified";
      if (item.verification_tier !== expectedCoreTier) {
        errors.push(`ID ${idStr}: core daily practice must have verification_tier '${expectedCoreTier}' (got ${JSON.stringify(item.verification_tier)})`);
      }
      // ID 305 (Fajr ziyarah for Imam al-Mahdi) is a compiled ziyarah from Misbah al-Za'ir / Bihar vol. 99 p. 114
      // with compiler provenance rather than a fabricated Imam attribution.
      const hasVerifiedNumericAndSpecific = byIdCits.some(
        c =>
          (c.narrator_specificity === "specific" || (item.id === 305 && c.narrator_specificity === "compiler")) &&
          Number.isInteger(c.page) &&
          c.page >= 1
      );
      if (!hasVerifiedNumericAndSpecific) {
        errors.push(`ID ${idStr}: core daily practice must have at least one specific-narrator citation with numeric page`);
      }
    }

    const existingSourceIds = new Set(byIdCits.map(c => c?.source_id).filter(Boolean));
    const hasPrimarySource = byIdCits.some(c => sourceById.get(c?.source_id)?.source_tier === "primary");
    const hasSecondarySource = byIdCits.some(c => sourceById.get(c?.source_id)?.source_tier === "secondary");
    if (item.entry_kind === "practice" && hasPrimarySource) {
      primarySourcePracticeCount++;
    }
    const fadilaNorm = normalizeArabicCore(item.fadila || "");
    const bodyNorm = item.entry_kind === "practice" ? normalizeArabicCore(item.arabic_text || "") : "";
    const aboutNorm = normalizeArabicCore(item.about || "");
    const afterZiyarahNorm = normalizeArabicCore(item.after_ziyarah || "");
    const primaryNoteNorm = normalizeArabicCore(item.primary_source_note || "");
    const proseCorpus = [fadilaNorm, bodyNorm, aboutNorm, afterZiyarahNorm, primaryNoteNorm].filter(Boolean).join(" ");
    const noteNorm = normalizeArabicCore(byIdCits.map(c => c?.note || "").join(" "));
    let hasProseOmittedBook = false;
    for (const pat of PROSE_BOOK_PATTERNS) {
      if (existingSourceIds.has(pat.id)) continue;
      if (pat.re.test(proseCorpus) || (!hasPrimarySource && pat.re.test(noteNorm))) {
        hasProseOmittedBook = true;
        errors.push(`ID ${idStr}: prose mentions cataloged book '${pat.id}' without a matching structured citation`);
      }
    }
    for (const apat of PROSE_AUTHOR_PATTERNS) {
      if (apat.acceptedIds.some(sid => existingSourceIds.has(sid))) continue;
      if (apat.re.test(proseCorpus)) {
        hasProseOmittedBook = true;
        errors.push(`ID ${idStr}: prose attributes work to '${apat.label}' without a matching structured citation`);
      }
    }
    if (hasProseOmittedBook) {
      proseOmittedPrimaryCount++;
    }

    // Scan citations[].note for all 24 non-compiler books even when a primary source is already linked
    for (const pat of NOTE_BOOK_PATTERNS) {
      if (existingSourceIds.has(pat.id)) continue;
      if (pat.re.test(noteNorm)) {
        unlinkedNoteBookPairs++;
        errors.push(`ID ${idStr}: citations[].note mentions cataloged book '${pat.id}' without a matching structured citation`);
      }
    }

    // Cross-check cataloged scholar names mentioned in citations[].note
    for (const apat of NOTE_AUTHOR_PATTERNS) {
      if (apat.practiceOnly && item.entry_kind !== "practice") continue;
      if (apat.acceptedIds.some(sid => existingSourceIds.has(sid))) continue;
      if (apat.uncatalogedBookRe && apat.uncatalogedBookRe.test(noteNorm)) continue;
      if (apat.re.test(noteNorm)) {
        unlinkedNoteBookPairs++;
        errors.push(`ID ${idStr}: citations[].note mentions cataloged scholar '${apat.label}' without linking any of their cataloged works`);
      }
    }

    // Chronological guard: block reference_note records with post-classical (1000+ AH / Safavid) markers from citing primary classical hadith books
    if (
      item.entry_kind === "reference_note" &&
      hasPrimarySource &&
      POST_CLASSICAL_REFERENCE_MARKER_RE.test(normalizeArabicCore(item.arabic_text || ""))
    ) {
      errors.push(`ID ${idStr}: post-classical reference_note (1000+ AH / Safavid marker) must not cite classical primary hadith books`);
    }

    // Reject secondary-only entries claiming primary hadith sources in citations[].note
    if (!hasPrimarySource && hasSecondarySource && SECONDARY_PRIMARY_CLAIM_RE.test(noteNorm)) {
      errors.push(`ID ${idStr}: secondary-only entry claims primary hadith sources in citations[].note`);
    }

    for (let i = 0; i < byIdCits.length; i++) {
      totalCitations++;
      const cc = byIdCits[i];
      const fc = fullCits[i];
      const src = sourceById.get(cc?.source_id);
      if (!src) {
        errors.push(`ID ${idStr} citation[${i}]: unknown source_id ${JSON.stringify(cc?.source_id)}`);
        continue;
      }
      if (src.book_title !== fc.primary_book) {
        errors.push(`ID ${idStr} citation[${i}]: book_title mismatch (${src.book_title} vs ${fc.primary_book})`);
      }
      if (src.author !== fc.author) {
        errors.push(`ID ${idStr} citation[${i}]: author mismatch (${src.author} vs ${fc.author})`);
      }
      if (cc.source_id !== fc.source_id) {
        errors.push(`ID ${idStr} citation[${i}]: source_id mismatch (${cc.source_id} vs ${fc.source_id})`);
      }
      if (src.edition !== fc.edition) {
        errors.push(`ID ${idStr} citation[${i}]: edition mismatch (${src.edition} vs ${fc.edition})`);
      }
      if (src.source_tier !== fc.source_tier) {
        errors.push(`ID ${idStr} citation[${i}]: source_tier mismatch (${src.source_tier} vs ${fc.source_tier})`);
      }

      // Structured citation schema validation
      if (typeof cc.narrator !== "string" || !cc.narrator.trim()) {
        errors.push(`ID ${idStr} citation[${i}]: missing or empty 'narrator'`);
      }
      if (typeof cc.section !== "string" || !cc.section.trim()) {
        errors.push(`ID ${idStr} citation[${i}]: missing or empty 'section'`);
      }
      if (!VALID_NARRATOR_SPECIFICITIES.has(cc.narrator_specificity)) {
        errors.push(`ID ${idStr} citation[${i}]: invalid 'narrator_specificity' ${JSON.stringify(cc.narrator_specificity)}`);
      }
      if (cc.volume !== undefined && (!Number.isInteger(cc.volume) || cc.volume < 1)) {
        errors.push(`ID ${idStr} citation[${i}]: 'volume' must be a positive integer when present`);
      }
      if (cc.page !== undefined && (!Number.isInteger(cc.page) || cc.page < 1)) {
        errors.push(`ID ${idStr} citation[${i}]: 'page' must be a positive integer when present`);
      }

      if (cc.narrator_specificity === "specific" && typeof cc.narrator === "string" && UNNAMED_MANUSCRIPT_NARRATOR_RE.test(cc.narrator)) {
        errors.push(`ID ${idStr} citation[${i}]: unnamed-manuscript narrator must not use narrator_specificity='specific' (${cc.narrator})`);
      }

      if (cc.narrator_specificity === "generic_umbrella") {
        genericUmbrellaCount++;
        if (isDaily) {
          errors.push(`ID ${idStr} citation[${i}]: daily practice must not use 'generic_umbrella' narrator (${item.title})`);
        }
        if (hasTitleAttribution) {
          errors.push(`ID ${idStr} citation[${i}]: direct Prophet/Imam title attribution must not use 'generic_umbrella' narrator (${item.title})`);
        }
        if (hasFadilaAttribution) {
          errors.push(`ID ${idStr} citation[${i}]: direct Prophet/Imam fadila attribution must not use 'generic_umbrella' narrator (${item.title})`);
        }
        if (hasOpeningArabicAttribution) {
          errors.push(`ID ${idStr} citation[${i}]: explicit opening arabic_text attribution must not use 'generic_umbrella' narrator (${item.title})`);
        }
      }
      if (Number.isInteger(cc.page) && cc.page >= 1) {
        numericPageCount++;
      } else {
        unpaginatedCitationCount++;
      }

      if (
        entry.verification_status === "mafatih_only" &&
        item.type !== "صلوات ركعتية" &&
        typeof cc.note === "string" &&
        cc.note.includes("هذه الصلاة")
      ) {
        errors.push(
          `ID ${idStr} citation[${i}]: non-prayer mafatih_only entry (type=${JSON.stringify(item.type)}) must not use prayer-specific phrase "هذه الصلاة" in note`
        );
      }

      // Reject boilerplate مفاتيح الجنان misattribution inside الباقيات الصالحات (preserving accurate historical appendix notes)
      if (
        item.book === "الملحقات 2: الباقيات الصالحات" &&
        typeof cc.note === "string" &&
        BAQIYAT_BOILERPLATE_MAFATIH_NOTE_RE.test(cc.note)
      ) {
        errors.push(
          `ID ${idStr} citation[${i}]: Baqiyat al-Salihat entry must not use boilerplate "كما أشار إليه التوثيق المرجعي في مفاتيح الجنان" in note`
        );
      }

      // Cross-check opening arabic_text Imam Musa al-Kadhim attribution against citation narrator
      if (
        typeof item.arabic_text === "string" &&
        OPENING_MUSA_AL_KADHIM_RE.test(normalizeArabicCore(item.arabic_text.trim().slice(0, 120))) &&
        typeof cc.narrator === "string" &&
        cc.narrator.includes("جعفر الصادق") &&
        !cc.narrator.includes("موسى") &&
        !cc.narrator.includes("الكاظم")
      ) {
        errors.push(
          `ID ${idStr} citation[${i}]: opening arabic_text attributes narration to Imam Musa al-Kadhim (AS) but citation narrator says ${JSON.stringify(cc.narrator)}`
        );
      }

      // Generalized book-division check (blocks non-existent divisions on al-Faqih, al-Kafi, Tahdhib, Bihar)
      const forbiddenDivs = SOURCE_FORBIDDEN_DIVISION_RULES.get(cc.source_id);
      if (forbiddenDivs) {
        for (const divRule of forbiddenDivs) {
          if (divRule.re.test(cc.section || "") || divRule.re.test(fc.volume_page || "")) {
            errors.push(`ID ${idStr} citation[${i}]: ${cc.source_id} uses non-existent division matching ${divRule.re} (expected ${divRule.expected})`);
          }
        }
      }

      // Bihar al-Anwar numeric volume-to-division range guard (e.g. vol. 84 belongs to كتاب الصلاة, not كتاب الدعاء)
      if (cc.source_id === "bihar_al_anwar" && Number.isInteger(cc.volume)) {
        const volRule = BIHAR_VOLUME_DIVISION_RULES.find(r => cc.volume >= r.minVol && cc.volume <= r.maxVol);
        if (volRule) {
          const sec = cc.section || "";
          const vp = fc.volume_page || "";
          if (!volRule.expectedRe.test(sec) || !volRule.expectedRe.test(vp)) {
            errors.push(
              `ID ${idStr} citation[${i}]: bihar_al_anwar vol. ${cc.volume} must reference ${volRule.expectedLabel} (got section=${JSON.stringify(sec)})`
            );
          }
        }
      }

      // Note-vs-section consistency guard: explicit book division in citations[0].note must match sibling citation sections
      if (i > 0 && byIdCits[0] && typeof byIdCits[0].note === "string") {
        for (const probe of NOTE_EXPLICIT_DIVISION_PROBES) {
          if (cc.source_id === probe.sourceId && probe.noteRe.test(byIdCits[0].note)) {
            if (!probe.expectedSectionRe.test(cc.section || "") || !probe.expectedSectionRe.test(fc.volume_page || "")) {
              errors.push(
                `ID ${idStr} citation[${i}]: ${cc.source_id} section contradicts citations[0].note (${probe.label})`
              );
            }
          }
        }
      }

      // Imam-to-Imam chronological anachronism check: a narrator who died before a subject Imam was born cannot narrate their ziyarah/salawat
      if (cc.narrator_specificity === "specific" && typeof cc.narrator === "string") {
        const subjectTextNorm = normalizeArabicCore(`${item.title || ""} ${cc.section || ""}`);
        const subjectImam = SUBJECT_IMAM_BIRTH_YEARS.find(s => s.re.test(subjectTextNorm));
        if (subjectImam) {
          const narrNormForChrono = normalizeArabicCore(cc.narrator);
          const narratorImam = INFALLIBLE_DEATH_YEARS.find(m => m.re.test(narrNormForChrono));
          if (narratorImam && narratorImam.deathYear < subjectImam.birthYear) {
            errors.push(
              `ID ${idStr} citation[${i}]: Imam-to-Imam chronological anachronism — ${narratorImam.label} (d. ${narratorImam.deathYear} AH) cannot narrate a ziyarah/salawat for ${subjectImam.label} (b. ${subjectImam.birthYear} AH)`
            );
          }
        }
      }

      // Generalized chronological isnad check: late classical transmitter directly narrating ('عن') from early Infallible without 'بإسناده'
      if (typeof cc.narrator === "string" && cc.narrator.includes(" عن ") && !cc.narrator.includes("بإسناده")) {
        const [lhsRaw, rhsRaw] = cc.narrator.split(/\s+عن\s+/, 2);
        const lhsNorm = normalizeArabicCore(lhsRaw || "");
        const rhsNorm = normalizeArabicCore(rhsRaw || "");
        const tx = CLASSICAL_TRANSMITTER_DEATH_YEARS.find(t => t.re.test(lhsNorm));
        const im = INFALLIBLE_DEATH_YEARS.find(m => m.re.test(rhsNorm));
        if (tx && im && tx.deathYear - im.deathYear > CHRONOLOGICAL_ISNAD_GAP_YEARS) {
          errors.push(
            `ID ${idStr} citation[${i}]: chronological anachronism — ${tx.label} (d. ${tx.deathYear} AH) directly narrating from ${im.label} (d. ${im.deathYear} AH) requires 'بإسناده'`
          );
        }
      }

      // Generalized single-narrator cross-check across title, fadila, and full arabic_text against citations[].narrator
      if (cc.narrator_specificity === "specific" && typeof cc.narrator === "string") {
        const narrNorm = normalizeArabicCore(cc.narrator);
        const titleNorm = normalizeArabicCore(item.title || "");
        const titleMatchesNarrator =
          (titleNorm.includes("امير المؤمنين") && narrNorm.includes("امير المؤمنين")) ||
          (titleNorm.includes("فاطمه") && narrNorm.includes("فاطمه")) ||
          (titleNorm.includes("الحسن") && narrNorm.includes("الحسن")) ||
          (titleNorm.includes("الحسين") && narrNorm.includes("الحسين"));
        const fadilaMatchedProbes = EXPLICIT_SINGLE_NARRATOR_PROBES.filter(p => p.re.test(fadilaNorm));
        const shouldCheckFadila = !titleMatchesNarrator || fadilaMatchedProbes.length === 1;
        const probeTexts = [titleNorm, shouldCheckFadila ? fadilaNorm : "", fullArabicNorm].filter(Boolean);
        for (const pText of probeTexts) {
          const matchedProbes = EXPLICIT_SINGLE_NARRATOR_PROBES.filter(p => p.re.test(pText));
          if (matchedProbes.length === 1 && !matchedProbes[0].expectRe.test(narrNorm)) {
            errors.push(
              `ID ${idStr} citation[${i}]: text explicitly attributes narration to ${matchedProbes[0].label} but citation narrator says ${JSON.stringify(cc.narrator)}`
            );
          }
        }
      }

      if ("volume_page" in cc) {
        errors.push(`ID ${idStr} citation[${i}]: redundant 'volume_page' must be omitted from ${chunkPath}`);
      }
      for (const field of ["narrator", "narrator_specificity", "section", "note"]) {
        if ((cc[field] ?? "") !== (fc[field] ?? "")) {
          errors.push(`ID ${idStr} citation[${i}]: '${field}' diverges between ${chunkPath} and mafatih_full.json`);
        }
      }
      for (const numField of ["volume", "page"]) {
        if (cc[numField] !== fc[numField]) {
          errors.push(`ID ${idStr} citation[${i}]: '${numField}' diverges between ${chunkPath} and mafatih_full.json`);
        }
      }
    }
  }

  for (const idStr of Object.keys(citations)) {
    if (!fullById.has(idStr)) {
      errors.push(`ID ${idStr}: present in sharded citation chunks but missing from data/mafatih_full.json`);
    }
  }

  // Verify embedded citations in combined chunks data/details/chunk_0.json..chunk_14.json match data/mafatih_full.json
  const shardedChunks = new Map();
  for (let i = 0; i < DETAIL_CHUNK_COUNT; i++) {
    try {
      const chunkObj = readJson(`data/details/chunk_${i}.json`);
      shardedChunks.set(i, chunkObj);
      for (const idStr of Object.keys(chunkObj || {})) {
        const numId = Number(idStr);
        if (!fullById.has(idStr)) {
          errors.push(`ID ${idStr}: present in data/details/chunk_${i}.json but missing from data/mafatih_full.json`);
        } else if (Math.floor(numId / DETAIL_CHUNK_STEP) !== i) {
          errors.push(`ID ${idStr}: placed in wrong combined chunk data/details/chunk_${i}.json (expected chunk_${Math.floor(numId / DETAIL_CHUNK_STEP)}.json)`);
        }
      }
    } catch (err) {
      errors.push(`Combined chunk data/details/chunk_${i}.json error: ${err.message}`);
    }
  }
  for (const item of full) {
    const idStr = String(item.id);
    const chunkNum = Math.floor(item.id / DETAIL_CHUNK_STEP);
    const chunkObj = shardedChunks.get(chunkNum);
    if (!chunkObj) continue;
    const expectedCompact = {
      ...(item.verification_status && item.verification_status !== "verified"
        ? { verification_status: item.verification_status }
        : {}),
      citations: (Array.isArray(item.citations) ? item.citations : []).map(projectCompactCitation)
    };
    if (!(idStr in chunkObj)) {
      errors.push(`ID ${idStr}: missing from data/details/chunk_${chunkNum}.json`);
    } else {
      const rec = chunkObj[idStr] || {};
      const actualCompact = {
        ...("verification_status" in rec ? { verification_status: rec.verification_status } : {}),
        citations: rec.citations
      };
      if (JSON.stringify(actualCompact) !== JSON.stringify(expectedCompact)) {
        errors.push(`ID ${idStr}: embedded citation record in data/details/chunk_${chunkNum}.json diverges from data/mafatih_full.json`);
      }
    }
  }

  // Targeted regression locks for ID 427 (Imam Musa al-Kadhim AS)
  // and Ziyarat Amin Allah (IDs 232 & 312: Jabir ibn Yazid al-Ju'fi, not Jabir al-Ansari)
  // (Chronological بإسناده checks for IDs 53, 121, 304 are now enforced generally via CLASSICAL_TRANSMITTER_DEATH_YEARS above)
  const item427 = fullById.get("427");
  if (!item427 || !item427.citations?.[0]?.narrator?.includes("موسى الكاظم")) {
    errors.push(`ID 427: citations[0].narrator must attribute narration to Imam Musa al-Kadhim (AS)`);
  }
  for (const aminId of ["232", "312"]) {
    const aminItem = fullById.get(aminId);
    const aminCits = Array.isArray(aminItem?.citations) ? aminItem.citations : [];
    for (let i = 0; i < aminCits.length; i++) {
      const narr = aminCits[i]?.narrator || "";
      if (narr.includes("الأنصاري") || !narr.includes("جابر بن يزيد الجعفي")) {
        errors.push(`ID ${aminId} citation[${i}] (Ziyarat Amin Allah): must attribute narration to Jabir ibn Yazid al-Ju'fi, not Jabir al-Ansari (got ${JSON.stringify(narr)})`);
      }
    }
  }

  if (genericUmbrellaCount > MAX_GENERIC_UMBRELLA_CITATIONS) {
    errors.push(
      `Ratchet failed: generic_umbrella citation count is ${genericUmbrellaCount}, exceeding max allowed ${MAX_GENERIC_UMBRELLA_CITATIONS}`
    );
  }
  if (numericPageCount < MIN_NUMERIC_PAGE_CITATIONS) {
    errors.push(
      `Ratchet failed: numeric page (>= 1) citation count is ${numericPageCount}, below min required ${MIN_NUMERIC_PAGE_CITATIONS}`
    );
  }
  if (proseOmittedPrimaryCount > MAX_PROSE_OMITTED_PRIMARY_ENTRIES) {
    errors.push(
      `Ratchet failed: prose-omitted primary source entry count is ${proseOmittedPrimaryCount}, exceeding max allowed ${MAX_PROSE_OMITTED_PRIMARY_ENTRIES}`
    );
  }
  if (unlinkedNoteBookPairs > MAX_UNLINKED_NOTE_BOOK_PAIRS) {
    errors.push(
      `Ratchet failed: unlinked note-mentioned classical book pairs is ${unlinkedNoteBookPairs}, exceeding max allowed ${MAX_UNLINKED_NOTE_BOOK_PAIRS}`
    );
  }
  if (primarySourcePracticeCount < MIN_PRIMARY_SOURCE_PRACTICE_ENTRIES) {
    errors.push(
      `Ratchet failed: primary-source practice entry count is ${primarySourcePracticeCount}, below min required ${MIN_PRIMARY_SOURCE_PRACTICE_ENTRIES}`
    );
  }

  return {
    name: "citations",
    ok: errors.length === 0,
    errors,
    summary: `${sources.length} sources and ${totalCitations} structured citations (${numericPageCount} numeric page >= 1, ${unpaginatedCitationCount} unpaginated, ${genericUmbrellaCount}/${MAX_GENERIC_UMBRELLA_CITATIONS} generic_umbrella, ${primarySourcePracticeCount} primary-source practices, ${umbrellaLinkedPracticeCount} umbrella_linked practices, ${secondaryLinkedPracticeCount} secondary_linked practices, ${proseOmittedPrimaryCount}/${MAX_PROSE_OMITTED_PRIMARY_ENTRIES} prose-omitted primary gaps, ${unlinkedNoteBookPairs}/${MAX_UNLINKED_NOTE_BOOK_PAIRS} unlinked note book pairs) across ${full.length} records verified with 100% 8-tier parity`
  };
}

await runCli(import.meta.url, validateCitations);
