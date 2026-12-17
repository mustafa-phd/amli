import { runCli, loadCoreDatasets } from "./lib/load-data.mjs";
import { stripArabicDiacritics } from "./lib/arabic-text.mjs";
import WorshipSchedule from "../../assets/js/worship-schedule.js";

// Audited prayer/wudu-prescribing practices that must require wudu
const REQUIRED_WUDU_PRACTICE_IDS = [
  19, 76, 106, 109, 111, 113, 116, 117, 119, 122, 123, 125,
  126, 130, 137, 140, 156, 157, 158, 159, 180, 187, 191,
  192, 195, 198, 201, 207, 212, 213, 219, 240, 246, 248, 304,
  364, 478, 480, 577, 578, 638, 674, 685, 686, 688
];

// Entries that mention rak'ahs only descriptively (virtues/merits, burial rulings, or overview of Istikharah types)
const RAKAH_MENTION_ONLY_IDS = new Set([239, 266, 348, 379, 665]);

// Wave 8, Wave 10 & Wave 14 audited classification regression locks
const AUDITED_PRACTICE_IDS = [211, 226, 248, 269, 419, 420, 427, 429, 445, 466, 468, 671, 683, 702];
const AUDITED_REFERENCE_NOTE_IDS = [
  95, 221, 233, 282, 290, 310, 327, 332, 333, 334, 337, 340,
  341, 346, 348, 379, 409, 411, 494, 679, 690
];
const AUDITED_REFERENCE_NOTE_SET = new Set(AUDITED_REFERENCE_NOTE_IDS);
const DUPLICATE_FATIHA_RE = /بعد\s+الفاتحة\s+سورة\s+الفاتحة/;
const WEEKLY_NIYYAH_RAW_WEEKDAY_RE = /«يوم\s+(?:السبت|الأحد|الاحد|الاثنين|الإثنين|الثلاثاء|الأربعاء|الاربعاء|الخميس|الجمعة)/;
const OCCASION_BOUND_TITLE_RE = /(?:عند\s+(?:الخروج|رؤية|النظر|قبر|القبر|سرداب|الخوف|حدوث|نزول|الوقوع|الكربة|الهم)|قبل\s+المطالعة|في\s+(?:المنام|سجدة|الشدة|الأمر\s+الشديد)|قنوت\s+|دعاء\s+العقيقة|لقرقرة\s+البطن|للأمان\s+من\s+اللصوص|بعد\s+زيارة|وداع\s+|لتيسير\s+(?:عسر\s+)?الولادة|لمن\s+يبيت\s+وحيدا|دعاء\s+للميت|(?:ال|لل)خلاص\s+من\s+السجن|رقعة\s+|لمرض\s+ولدها)/;
const CONTRADICTORY_ANYTIME_CLAUSE = "في أي وقت دون تقيد بزمان محدد";
const DIRECT_SUPPLICATION_OPENING_RE = /^(?:اللهم|الهي|إلهي|يا\s+[\u0621-\u064A]|سبحان\s+[\u0621-\u064A]|اشهد\s+ان|أشهد\s+أن|ربنا|رب\s+[\u0621-\u064A]|اعوذ\s+بالله|أعوذ\s+بالله)/;
const WEEKLY_AFTER_ZIYARAH_IDS = [40, 41, 42, 44, 45, 46, 48, 49];
const RAW_WEEKDAY_SPLICE_RE = /في\s+ختام\s+يوم\s+(?:السبت|الأحد|الاحد|الاثنين|الإثنين|الثلاثاء|الأربعاء|الاربعاء|الخميس|الجمعة)/;

const RAKAH_PRESCRIPTION_RE = /(?:صلاة\s+(?:ركعتين|ركعتي|أربع|ست|عشر|اثنتي|مئة|الألف|الليلة|الليالي|أول\s+الشهر|سلمان)|تُ?ؤدّ?ي\s+صلاة[^.\n]{0,40}ركعتين|يُ?صلّ?ي\s+(?:فيه\s+|في\s+أسحار[^.\n]*?)?(?:ركعتين|ركعات|إحدى\s+عشرة\s+ركعة|اثنتي\s+عشرة\s+ركعة|الظهر\s+والعصر)|ركعتان\s+يقرأ|قنوت\s+صلاة\s+الوتر|بأن\s+يتوضأ\s+ويستقبل\s+القبلة)/;

// Mandatory wudu / rak'ah instructions in guide.performance / after_ziyarah (checked after stripping quoted «...» titles)
const GUIDE_MANDATORY_WUDU_OR_PRAYER_RE = /(?:ب?ركعتي\s+(?:صلاة\s+)?الزيارة|(?:^|[،؛.\s])(?:الوضوء|توضأ|يتوضأ)(?:\s|$|[،؛.]))/;
const ZIYARAH_RAKAH_PHRASE_RE = /ب?ركعتي\s+(?:صلاة\s+)?الزيارة/;
const GUIDE_OPTIONAL_WUDU_RE = /يُ?ستحب\s+(?:الاستعداد\s+بالطهارة\s+و)?الوضوء/;
const POST_TASLIM_DUA_GUIDE_RE = /بعد\s+التسليم\s+يُ?قرأ\s+الدعاء/;
const SUPPLICATION_BODY_MARKER_RE = /(?:اللهم|ربنا|رب\s+[\u0621-\u064A]|يا\s+[\u0621-\u064A]|اسالك|أسألك|ادعوك|أدعوك|اعوذ|أعوذ)/;

// High-signal title topics that must align with at least one topical keyword in arabic_text
const TITLE_TOPIC_GUARDS = [
  { titleRe: /آداب\s+الزيارة/, bodyRe: /(?:الزيارة|زيارة|الزائر|المشهد|الحرم|القبر|السلام\s+عليك)/, label: "زيارة" },
  { titleRe: /^صلاة\s+/, bodyRe: /(?:صلاة|ركع|الفاتحة|التشهد|التسليم|القنوت|السجود|الركوع|التكبير)/, label: "صلاة" },
  { titleRe: /العقيقة|عقيقة/, bodyRe: /(?:العقيقة|عقيقة|المولود|الذبح|الشاة)/, label: "عقيقة" },
  { titleRe: /الجنازة|جنازة/, bodyRe: /(?:الجنازة|جنازة|الميت|القبر|السرير|تشييع|الموت|القبور)/, label: "جنازة" },
  { titleRe: /اللحية|لحية/, bodyRe: /(?:اللحية|لحية|الشارب|حلق)/, label: "لحية" }
];

// Explicit rak'ah structure keyword required in arabic_text for all صلوات ركعتية entries
const RAKAH_STRUCTURE_KEYWORD_RE = /ركع/;

// Wave 11 PR A1: Canonical opening and minimum-length checks for restored flagship Ziyarat (10) & A'mal (7)
const WAVE11_FLAGSHIP_CHECKS = [
  { id: 229, minLen: 1500, opening: "السلام عليك يا ولي الله، أنت أول مظلوم" },
  { id: 236, minLen: 1500, opening: "السلام على رسول الله" },
  { id: 238, minLen: 1200, opening: "السلام على أبي الأئمة وخليل النبوة" },
  { id: 243, minLen: 1200, opening: "الحمد لله الملك الحق المبين" },
  { id: 271, minLen: 2000, opening: "السلام عليك يا ولي الله وابن وليه" },
  { id: 274, minLen: 1500, opening: "السلام عليك يا أبا جعفر محمد بن علي" },
  { id: 291, minLen: 1000, opening: "السلام عليكما يا وليي الله" },
  { id: 292, minLen: 1800, opening: "السلام عليك يا أبا الحسن علي بن محمد" },
  { id: 293, minLen: 1800, opening: "السلام عليك يا مولاي يا أبا محمد الحسن بن علي" },
  { id: 301, minLen: 1800, opening: "السلام عليك يا خليفة الله" },
  { id: 106, minLen: 900, opening: "ليلة الرغائب" },
  { id: 111, minLen: 1200, opening: "ليلة النصف من شهر رجب" },
  { id: 140, minLen: 1400, opening: "أسحار شهر رمضان" },
  { id: 159, minLen: 1600, opening: "ليالي القدر المباركة" },
  { id: 187, minLen: 1600, opening: "يوم عرفة" },
  { id: 192, minLen: 1500, opening: "يوم عيد الغدير" },
  { id: 240, minLen: 1200, opening: "يستحب الدخول إلى مسجد الكوفة" }
];

// Wave 13B: Canonical opening, closing, and minimum-length locks for Anthology ID 77 and all 15 Whispered Prayers (IDs 78-92)
const WAVE13B_MUNAJAT_CHECKS = [
  { id: 77, minLen: 22000, opening: "المناجاة الخمس عشرة للإمام علي بن الحسين زين العابدين", closing: "برحمتك يا أرحم الراحمين ويا أكرم الأكرمين" },
  { id: 78, minLen: 1900, opening: "إلهي ألبستني الخطايا ثوب مذلتي", closing: "وتقبل توبتي وكفر خطيئتي بمنك ورحمتك يا أرحم الراحمين" },
  { id: 79, minLen: 1200, opening: "إلهي إليك أشكو نفسا بالسوء أمارة", closing: "وعن المعاصي عاصما برأفتك ورحمتك يا أرحم الراحمين" },
  { id: 80, minLen: 1500, opening: "إلهي أتراك بعد الإيمان بك تعذبني", closing: "ووفيت كل نفس ما كسبت وهم لا يظلمون" },
  { id: 81, minLen: 1450, opening: "يا من إذا سأله عبد أعطاه", closing: "وتجلو به عن بصيرتي غشوات العمى برحمتك يا أرحم الراحمين" },
  { id: 82, minLen: 1650, opening: "إلهي إن كان قل زادي في المسير إليك", closing: "من العذاب والنقمة برحمتك يا أرحم الراحمين" },
  { id: 83, minLen: 1500, opening: "إلهي أذهلني عن إقامة شكرك تتابع طولك", closing: "يا عظيم يا كريم برحمتك يا أرحم الراحمين" },
  { id: 84, minLen: 950, opening: "اللهم ألهمنا طاعتك وجنبنا معصيتك", closing: "إنك على كل شيء قدير وبالإجابة جدير برحمتك يا أرحم الراحمين" },
  { id: 85, minLen: 1750, opening: "سبحانك ما أضيق الطرق على من لم تكن دليله", closing: "يا نعيمي وجنتي ويا دنياي وآخرتي يا أرحم الراحمين" },
  { id: 86, minLen: 1650, opening: "إلهي من ذا الذي ذاق حلاوة محبتك", closing: "واجعلني من أهل الإسعاد والحظوة عندك يا مجيب يا أرحم الراحمين" },
  { id: 87, minLen: 920, opening: "إلهي ليس لي وسيلة إليك إلا عواطف رأفتك", closing: "ولا تبلني بالخيبة والخسران يا سميع الدعاء يا أرحم الراحمين" },
  { id: 88, minLen: 1550, opening: "إلهي كسري لا يجبره إلا لطفك وحنانك", closing: "واكنفه تحت ظلك الظليل يا كريم يا جميل يا أرحم الراحمين" },
  { id: 89, minLen: 1650, opening: "إلهي قصرت الألسن عن بلوغ ثنائك", closing: "يا عظيم يا جليل يا كريم يا منيل برحمتك ومنك يا أرحم الراحمين" },
  { id: 90, minLen: 1450, opening: "إلهي لولا الواجب من قبول أمرك", closing: "فأنجز لنا ما وعدتنا يا ذاكر الذاكرين ويا أرحم الراحمين" },
  { id: 91, minLen: 1350, opening: "اللهم يا ملاذ اللائذين ويا معاذ العائذين", closing: "وأن تحوينا في أكناف عصمتك برأفتك ورحمتك يا أرحم الراحمين" },
  { id: 92, minLen: 900, opening: "إلهي أسكنتنا دارا حفرت لنا حفر مكرها", closing: "برحمتك يا أرحم الراحمين ويا أكرم الأكرمين" }
];

// Wave 13B: Canonical opening, closing, and minimum-length locks for 13 restored flagship seasonal & weekly practices
const WAVE13B_SEASONAL_CHECKS = [
  { id: 19, minLen: 2200, opening: "أعمال يوم الجمعة المبارك", closing: "فإن الصدقة في ليلة الجمعة ويومها تضاعف أضعافا كثيرة" },
  { id: 96, minLen: 2600, opening: "شهر رجب الأصب من أشرف الشهور الحرم", closing: "والتصدق على الفقراء والمساكين وصلة الأرحام" },
  { id: 116, minLen: 2600, opening: "يوم السابع والعشرين من شهر رجب هو يوم المبعث النبوي الشريف", closing: "وأن تقضي حوائجي للدنيا والآخرة يا أرحم الراحمين" },
  { id: 119, minLen: 1900, opening: "شهر شعبان المعظم شهر شريف", closing: "وصيام أيام منه ولا سيما الأيام البيض والخميس والاثنين" },
  { id: 130, minLen: 2000, opening: "شهر رمضان المبارك هو شهر الله الأعظم", closing: "سبحان العلي الأعلى، سبحانه وبحمده، سبحانه وتعالى" },
  { id: 148, minLen: 2800, opening: "إن الله وملائكته يصلون على النبي", closing: "وملائكتك وعبادك الصالحين برحمتك يا أرحم الراحمين" },
  { id: 160, minLen: 2100, opening: "ليلة التاسع عشر من شهر رمضان المبارك", closing: "أو عافية أو بلاء أو بؤس أو نعماء، إنك سميع الدعاء" },
  { id: 180, minLen: 3600, opening: "يوم دحو الأرض هو اليوم الخامس والعشرون من شهر ذي القعدة", closing: "والاجتماع على ذكر الله تعالى والصدقة على الفقراء" },
  { id: 186, minLen: 2700, opening: "ليلة عرفة هي ليلة التاسع من شهر ذي الحجة", closing: "أن من زاره في ليلة عرفة وقاه الله شر سنته" },
  { id: 191, minLen: 2400, opening: "ليلة ويوم عيد الأضحى المبارك", closing: "الله أكبر على ما رزقنا من بهيمة الأنعام، والحمد لله على ما أبلانا" },
  { id: 198, minLen: 1500, opening: "يوم الأربعين هو اليوم العشرون من شهر صفر", closing: "ومواساة الزائرين وخدمتهم والتصدق في سبيل الله تعالى" },
  { id: 201, minLen: 2100, opening: "يوم السابع عشر من شهر ربيع الأول", closing: "وإظهار الفرح والتهنئة وتعظيم هذا العيد المبارك" },
  { id: 426, minLen: 2200, opening: "التعقيبات المختصة بصلاة الصبح", closing: "من خلفهم سدا فأغشيناهم فهم لا يبصرون" }
];

// Wave 14A: Canonical opening, closing, and minimum-length locks for 22 restored seasonal & Jamkaran practices
const WAVE14A_SEASONAL_CHECKS = [
  { id: 109, minLen: 1450, opening: "ليلة الثالث عشر من شهر رجب الأصب", closing: "فإنه غير منقوص ما أعطيت، وزدني من فضلك يا كريم" },
  { id: 110, minLen: 1300, opening: "يوم الثالث عشر من شهر رجب هو أول الأيام البيض", closing: "والاستغفار والصلاة على محمد وآل محمد الطيبين الطاهرين" },
  { id: 114, minLen: 1650, opening: "اليوم الخامس والعشرون من شهر رجب هو يوم استشهاد", closing: "وتفريج الكروب وقضاء الحوائج بالتوسل به عليه السلام" },
  { id: 117, minLen: 1350, opening: "آخر يوم من شهر رجب الأصب", closing: "يعطى ثواب الصديقين ويستجاب دعاؤه بإذن الله تعالى" },
  { id: 122, minLen: 1250, opening: "الليلة الأولى من شهر شعبان المعظم", closing: "والصلاة على محمد وآل محمد والتهيؤ لصيام هذا الشهر المبارك" },
  { id: 123, minLen: 1250, opening: "اليوم الأول من شهر شعبان المعظم", closing: "وقراءة الصلوات الشعبانية عند الزوال والمناجاة الشعبانية بخشوع وإقبال" },
  { id: 125, minLen: 1100, opening: "ليلة الثالث عشر من شهر شعبان المعظم", closing: "ودعاء كميل والاستغفار والتضرع إلى الله تعالى في قضاء الحوائج وغفران الذنوب" },
  { id: 126, minLen: 3500, opening: "ليلة النصف من شهر شعبان المعظم هي أفضل الليالي", closing: "اغفر لي العظيم فإنه لا يغفر الذنب العظيم إلا الرب العظيم" },
  { id: 127, minLen: 1500, opening: "يوم النصف من شهر شعبان المعظم هو يوم عيد مولد", closing: "وتجديد البيعة لإمام الزمان عجل الله تعالى فرجه الشريف" },
  { id: 137, minLen: 2650, opening: "ليالي شهر رمضان المبارك هي أشرف ليالي السنة", closing: "ومن كل سوء يا لا إله إلا أنت بحق لا إله إلا أنت فنجنا" },
  { id: 155, minLen: 1350, opening: "اليوم السادس من شهر رمضان المبارك", closing: "من الذكر وتلاوة القرآن بارك الله له في يومه وتقبل عمله" },
  { id: 156, minLen: 1500, opening: "الأيام البيض من شهر رمضان المبارك", closing: "من الاستغفار والتوبة وصلة الرحم وتلاوة القرآن الكريم" },
  { id: 157, minLen: 1650, opening: "ليلة الخامس عشر من شهر رمضان المبارك", closing: "وتهنئة المؤمنين بمولد الإمام الحسن المجتبى عليه السلام" },
  { id: 158, minLen: 1000, opening: "ليلة السابع عشر من شهر رمضان المبارك", closing: "والإكثار من الصلاة على محمد وآل محمد عليهم السلام" },
  { id: 173, minLen: 1600, opening: "الليلة الثالثة والعشرون من شهر رمضان المبارك", closing: "وتعظيم نهارها كليلها بالعبادة والذكر والدعاء" },
  { id: 194, minLen: 1750, opening: "شهر محرم الحرام هو شهر حزن أهل البيت عليهم السلام", closing: "بثأره مع وليه الإمام المهدي من آل محمد عليهم السلام" },
  { id: 195, minLen: 2250, opening: "ليلة الأول من شهر محرم ويومه هما مستهل السنة", closing: "بعد إذ هديتنا وهب لنا من لدنك رحمة إنك أنت الوهاب" },
  { id: 199, minLen: 1250, opening: "يوم الثامن والعشرين من شهر صفر هو يوم وفاة خاتم", closing: "النبي الأكرم صلى الله عليه وآله وإلى أهل بيته عليهم السلام" },
  { id: 200, minLen: 1250, opening: "ليلة الأول من شهر ربيع الأول هي ليلة المبيت", closing: "وذكر الله تعالى وشكره على نعمة الإسلام والولاية" },
  { id: 205, minLen: 1900, opening: "يوم العشرين من شهر جمادى الآخرة هو يوم عيد مبارك", closing: "والتهنئة بمولدها الشريف، وقراءة تسبيحها المأثور" },
  { id: 207, minLen: 1850, opening: "اليوم الأول من كل شهر قمري له أعمال شريفة مأثورة", closing: "رب لا تذرني فردا وأنت خير الوارثين" },
  { id: 498, minLen: 1700, opening: "صلاة الإمام الحجة المهدي عجل الله تعالى فرجه الشريف في مسجد جمكران", closing: "تعجيل فرج وليه وقضاء حوائجه للدنيا والآخرة" }
];

// Wave 14B: Canonical opening, closing, and minimum-length locks for all 11 remaining numbered-outline practices & 16 short editorial-fingerprint Ziyarat/Salawat/Munajat
const WAVE14B_RESTORED_CHECKS = [
  { id: 61, minLen: 1490, opening: "آيات الاسم الأعظم المأثورة عن أهل البيت عليهم السلام", closing: "يسبح له ما في السماوات والأرض وهو العزيز الحكيم" },
  { id: 62, minLen: 1230, opening: "ذكر خمس آيات من الاسم الأعظم المشتملة على التهليل المبارك", closing: "كفاه الله تعالى ما أهمه ويسر له أمره وقضى حاجته بإذنه" },
  { id: 94, minLen: 170, opening: "إلهي كفى بي عزا أن أكون لك عبدا", closing: "أنت كما أحب فاجعلني كما تحب" },
  { id: 113, minLen: 7800, opening: "عمل أم داود في يوم النصف من شهر رجب الأصب", closing: "ولو بقدر رأس الذبابة دموعا، فإن ذلك من علامة الإجابة" },
  { id: 147, minLen: 4300, opening: "التسبيحات العشر المأثورة في كل يوم من شهر رمضان المبارك", closing: "وسلام على المرسلين، والحمد لله رب العالمين" },
  { id: 212, minLen: 1330, opening: "آداب السفر المأثورة عن أهل البيت عليهم السلام", closing: "سأل الله خيرها وتعوذ به من شرها" },
  { id: 213, minLen: 1230, opening: "آداب الزيارة المأثورة التي ذكرها العلماء الأعلام", closing: "ويسأل الله تعالى أن لا يجعله آخر العهد من زيارته" },
  { id: 215, minLen: 1010, opening: "اللهم إن هذه بقعة طهرتها وعقوة شرفتها ومعالم زكيتها", closing: "وحسن الإقبال عليك، برحمتك يا أرحم الراحمين" },
  { id: 222, minLen: 820, opening: "السلام على رسول الله، السلام على نبي الله", closing: "واجعلنا معهم في الدنيا والآخرة برحمتك يا أرحم الراحمين" },
  { id: 246, minLen: 2980, opening: "أعمال مسجد السهلة المعظم، وهو من أعظم المساجد المباركة", closing: "ويكثر من الاستغفار والتضرع وطلب الحوائج للدنيا والآخرة" },
  { id: 251, minLen: 900, opening: "اللهم صل على محمد وآل محمد، وصل على الحسين المظلوم الشهيد", closing: "والمستشهدين بين يدي وليه القائم بأمرك يا أرحم الراحمين" },
  { id: 272, minLen: 940, opening: "السلام عليك يا أبا الحسن موسى بن جعفر الكاظم", closing: "فاشفع لي عند ربك، السلام عليك ورحمة الله وبركاته" },
  { id: 275, minLen: 990, opening: "اللهم صل على محمد بن علي الإمام التقي النقي الرضي المرضي", closing: "فاشفع لي عند ربك، السلام عليك ورحمة الله وبركاته" },
  { id: 276, minLen: 420, opening: "اللهم صل على محمد بن علي، باب المراد، وعلم الرشاد", closing: "وتقضي بها حوائجنا للدنيا والآخرة يا رب العالمين" },
  { id: 279, minLen: 960, opening: "السلام عليكما يا أولياء الله، السلام عليكما يا حجج الله", closing: "فاشفعا لي عند ربكما، السلام عليكما ورحمة الله وبركاته" },
  { id: 303, minLen: 860, opening: "اللهم صل على وليك والمنتظر لعدلك", closing: "مخافة أحد من الخلق، برحمتك يا أرحم الراحمين" },
  { id: 322, minLen: 340, opening: "اللهم صل على علي بن موسى الرضا المرتضى", closing: "متواصلة متواترة مترادفة، كأفضل ما صليت على أحد من أوليائك" },
  { id: 324, minLen: 650, opening: "اللهم صل على علي بن محمد، وصي الأوصياء، وإمام الأتقياء", closing: "على أحد من أوليائك وذرية أنبيائك يا إله العالمين" },
  { id: 342, minLen: 2390, opening: "في بيان حنوط الميت وكيفية الصلاة عليه كما ورد في الأخبار المأثورة", closing: "ربنا آتنا في الدنيا حسنة وفي الآخرة حسنة وقنا عذاب النار" },
  { id: 343, minLen: 1040, opening: "في آداب تشييع الجنازة والأذكار المأثورة فيها عن أهل البيت عليهم السلام", closing: "ويسأل الله تعالى للميت التثبيت عند المسألة والرحمة والرضوان" },
  { id: 374, minLen: 1310, opening: "السلام على أولياء الله وأصفيائه، السلام على أمناء الله وأحبائه", closing: "السلام عليكم أئمة الهدى ومصابيح الدجى ورحمة الله وبركاته" },
  { id: 479, minLen: 670, opening: "كيفية الاستخارة بالتسبيح المنسوب إلى إمام العصر عجل الله تعالى فرجه", closing: "وليتوكل المؤمن على الله تعالى في جميع أموره فإن من توكل على الله كفاه" },
  { id: 645, minLen: 560, opening: "إلهي أنت الصاحب في السفر، والخليفة في الأهل والمال والولد", closing: "إنك على كل شيء قدير يا أرحم الراحمين" },
  { id: 649, minLen: 620, opening: "إلهي طال شوقي إلى بيتك الحرام، وإلى مشاهد نبيك وأوليائك الكرام", closing: "يا كريم يا وهاب يا أرحم الراحمين" },
  { id: 683, minLen: 1280, opening: "في بيان أحكام العقيقة وآدابها المأثورة عن أهل البيت عليهم السلام", closing: "يكسر عظمها ويقطع لحمها وتصنع بها بعد الذبح ما شئت" }
];

// Wave 15: Canonical opening, closing, minimum-length, and zero-fingerprint locks for 15 Bab 3 Ziyarat/duas,
// 9 condensed Bab 1-2/Khatima/Mulhaqat entries, 5 restored prose-only entries, plus distinct IDs 492 & 502 (31 total)
const WAVE15_RESTORED_CHECKS = [
  { id: 25, minLen: 2600, opening: "اللهم أنت الذي استجبت لآدم وحواء", closing: "وأن تستجيب لي دعائي وتقضي حاجتي يا أرحم الراحمين" },
  { id: 68, minLen: 1550, opening: "يا أسمع السامعين، يا أبصر الناظرين", closing: "واجعلني من أتباعه وأشياعه والراضين بفعله برحمتك يا أرحم الراحمين" },
  { id: 76, minLen: 2100, opening: "سلام الله الكامل التام الشامل العام", closing: "سل الله تعالى في نجح طلبتي وإجابة دعوتي وكشف كربتي" },
  { id: 176, minLen: 1500, opening: "اللهم رب شهر رمضان الذي أنزلت فيه القرآن", closing: "فإنه لا يغفرها غيرك يا ذا الجلال والإكرام" },
  { id: 208, minLen: 850, opening: "روي أنه يستحب في الليلة الأولى من كل شهر قمري أن يصلي ركعتين", closing: "وصل على محمد وآل محمد برحمتك يا أرحم الراحمين" },
  { id: 214, minLen: 1430, opening: "اللهم إني وقفت على باب من أبواب بيوت نبيك", closing: "اللهم اغفر لي وارحمني وتب علي إنك أنت التواب الرحيم" },
  { id: 218, minLen: 2400, opening: "يا ممتحنة امتحنك الله الذي خلقك قبل أن يخلقك", closing: "وكفى بالله شهيدا وحسيبا وجازيا ومثيبا" },
  { id: 219, minLen: 1990, opening: "أشهد أن لا إله إلا الله وحده لا شريك له", closing: "وبلغ روح نبيك محمد وآله مني تحية وسلاما كثيرا" },
  { id: 224, minLen: 1500, opening: "السلام عليك يا عم رسول الله صلى الله عليه وآله", closing: "ولا يسعد من عاداكم، السلام عليك ورحمة الله وبركاته" },
  { id: 225, minLen: 1700, opening: "السلام على رسول الله، السلام على نبي الله", closing: "أشهد أنكم لنا فرط ونحن بكم لاحقون" },
  { id: 230, minLen: 1180, opening: "اللهم إني زرت هذا الإمام مقرا بإمامته", closing: "وأدخلني في شفاعته، برحمتك يا أرحم الراحمين" },
  { id: 231, minLen: 1280, opening: "السلام عليك يا أبا عبد الله، السلام عليك يا ابن رسول الله", closing: "وسلم تسليما كثيرا، والسلام عليك ورحمة الله وبركاته" },
  { id: 247, minLen: 1550, opening: "إلهي قد مد إليك الخاطئ المذنب يديه بحسن ظنه بك", closing: "اغفر لي وارحمني يا أرحم الراحمين وخير الغافرين" },
  { id: 248, minLen: 1150, opening: "اللهم يا ذا المنن السابغة، والآلاء الوازعة", closing: "وارحم عبدك الصالح صعصعة بن صوحان برحمتك يا أرحم الراحمين" },
  { id: 260, minLen: 2200, opening: "السلام عليك يا ابن رسول الله، السلام عليك يا ابن أمير المؤمنين", closing: "وفزتم فوزا عظيما، فيا ليتني كنت معكم فأفوز معكم" },
  { id: 277, minLen: 1350, opening: "السلام عليكما يا وليي الله، السلام عليكما يا حجتي الله", closing: "واجعل فرجنا مع فرجهم يا أرحم الراحمين" },
  { id: 281, minLen: 1200, opening: "السلام عليك يا أمير المؤمنين ووصي رسول رب العالمين", closing: "على ولاية أمير المؤمنين والأئمة الطاهرين برحمتك يا أرحم الراحمين" },
  { id: 284, minLen: 1650, opening: "السلام على رسول الله محمد بن عبد الله خاتم النبيين", closing: "ويصلي ركعتين عند قبره هدية له، ويدعو الله تعالى بحاجته" },
  { id: 287, minLen: 3800, opening: "اللهم إني أسألك يا الله الدائم في ملكه", closing: "وصلى الله على أطيب المرسلين محمد وآله الطاهرين" },
  { id: 328, minLen: 920, opening: "السلام عليك أيها السيد الزكي الطاهر الولي والداعي الحفي", closing: "الطيبين الطاهرين، والسلام عليك ورحمة الله وبركاته" },
  { id: 364, minLen: 1200, opening: "لا إله إلا الله الحليم الكريم، لا إله إلا الله العلي العظيم", closing: "وأن تجعلني من عتقائك وطلقائك من النار برحمتك يا أرحم الراحمين" },
  { id: 373, minLen: 1950, opening: "أيها الناس، إن يومكم هذا يوم يثاب فيه المحسنون", closing: "وصلى الله على سيدنا محمد وآله الطيبين الطاهرين، والسلام عليكم ورحمة الله وبركاته" },
  { id: 375, minLen: 990, opening: "اللهم إنك قلت وقولك الحق", closing: "وتب علي إنك أنت التواب الرحيم، برحمتك يا أرحم الراحمين" },
  { id: 378, minLen: 2200, opening: "اللهم عرفني نفسك، فإنك إن لم تعرفني نفسك لم أعرف نبيك", closing: "وتوفنا على ملته، واحشرنا في زمرته، برحمتك يا أرحم الراحمين" },
  { id: 383, minLen: 1450, opening: "السلام على رسول الله أمين الله على وحيه وعزائم أمره", closing: "في قضاء حوائجي وغفران ذنوبي، السلام عليك ورحمة الله وبركاته" },
  { id: 482, minLen: 750, opening: "يا حي يا قيوم، يا لا إله إلا أنت برحمتك أستغيث", closing: "ويسأل الله تعالى حاجته فإنها تقضى بإذن الله تعالى" },
  { id: 492, minLen: 650, opening: "لا حول ولا قوة إلا بالله العلي العظيم", closing: "واقض حاجتي عاجلا غير آجل برحمتك يا أرحم الراحمين" },
  { id: 493, minLen: 780, opening: "اللهم إني أسألك باسمك العظيم الأعظم", closing: "إنك على كل شيء قدير، برحمتك يا أرحم الراحمين" },
  { id: 502, minLen: 820, opening: "اللهم إني أستغفرك من كل ذنب أذنبته وخطيئة أخطأتها", closing: "إنك أنت التواب الرحيم، برحمتك يا أرحم الراحمين" },
  { id: 503, minLen: 740, opening: "أستغفر الله الذي لا إله إلا هو الحي القيوم وأتوب إليه", closing: "واغفر لي ولوالدي وللمؤمنين والمؤمنات برحمتك يا أرحم الراحمين" },
  { id: 505, minLen: 2200, opening: "روي عن الإمام الحسن العسكري عليه السلام في صلوات أيام الأسبوع", closing: "واقض حوائجي للدنيا والآخرة برحمتك يا أرحم الراحمين" }
];

// Wave 16: Canonical opening, closing, minimum-length, zero-editorial-header, and zero-self-reference locks
// for the 14 re-restored Wave 15 entries, ID 68, ID 702, IDs 185 & 528, ID 527, and 8 active severe editorial-fingerprint entries (27 total)
const WAVE16_RESTORED_CHECKS = [
  { id: 68, minLen: 1550, opening: "يا أسمع السامعين، يا أبصر الناظرين", closing: "واجعلني من أتباعه وأشياعه والراضين بفعله برحمتك يا أرحم الراحمين" },
  { id: 176, minLen: 1500, opening: "يصلي المؤمن في ليالي شهر رمضان المبارك ألف ركعة", closing: "فإنه لا يغفرها غيرك يا ذا الجلال والإكرام" },
  { id: 185, minLen: 1150, opening: "يستحب في اليوم الأول من شهر ذي الحجة أعمال شريفة مأثورة", closing: "حسبي حسبي حسبي من سؤالي علمك بحالي، فإن الله تعالى يكفيه شره" },
  { id: 208, minLen: 850, opening: "روي أنه يستحب في الليلة الأولى من كل شهر قمري أن يصلي ركعتين", closing: "وصل على محمد وآل محمد برحمتك يا أرحم الراحمين" },
  { id: 247, minLen: 1550, opening: "إلهي قد مد إليك الخاطئ المذنب يديه بحسن ظنه بك", closing: "اغفر لي وارحمني يا أرحم الراحمين وخير الغافرين" },
  { id: 248, minLen: 1150, opening: "اللهم يا ذا المنن السابغة، والآلاء الوازعة", closing: "وارحم عبدك الصالح صعصعة بن صوحان برحمتك يا أرحم الراحمين" },
  { id: 281, minLen: 1200, opening: "يستحب لمن زار الإمامين الكاظمين عليهما السلام أن يذهب إلى مسجد براثا", closing: "على ولاية أمير المؤمنين والأئمة الطاهرين برحمتك يا أرحم الراحمين" },
  { id: 284, minLen: 1650, opening: "السلام على رسول الله محمد بن عبد الله خاتم النبيين", closing: "ويصلي ركعتين عند قبره هدية له، ويدعو الله تعالى بحاجته" },
  { id: 364, minLen: 1200, opening: "يرفع المصلي يديه في قنوت صلاة الوتر ويقول", closing: "وأن تجعلني من عتقائك وطلقائك من النار برحمتك يا أرحم الراحمين" },
  { id: 373, minLen: 1950, opening: "أيها الناس، إن يومكم هذا يوم يثاب فيه المحسنون", closing: "وصلى الله على سيدنا محمد وآله الطيبين الطاهرين، والسلام عليكم ورحمة الله وبركاته" },
  { id: 482, minLen: 750, opening: "يا حي يا قيوم، يا لا إله إلا أنت برحمتك أستغيث", closing: "ويسأل الله تعالى حاجته فإنها تقضى بإذن الله تعالى" },
  { id: 492, minLen: 650, opening: "لا حول ولا قوة إلا بالله العلي العظيم", closing: "واقض حاجتي عاجلا غير آجل برحمتك يا أرحم الراحمين" },
  { id: 493, minLen: 780, opening: "اللهم إني أسألك باسمك العظيم الأعظم", closing: "إنك على كل شيء قدير، برحمتك يا أرحم الراحمين" },
  { id: 501, minLen: 1700, opening: "اللهم ارحمني بترك المعاصي أبدا ما أبقيتني", closing: "ولا يؤتيه إلا أنت، ولا حول ولا قوة إلا بالله العلي العظيم" },
  { id: 502, minLen: 820, opening: "اللهم إني أستغفرك من كل ذنب أذنبته وخطيئة أخطأتها", closing: "إنك أنت التواب الرحيم، برحمتك يا أرحم الراحمين" },
  { id: 503, minLen: 740, opening: "أستغفر الله الذي لا إله إلا هو الحي القيوم وأتوب إليه", closing: "واغفر لي ولوالدي وللمؤمنين والمؤمنات برحمتك يا أرحم الراحمين" },
  { id: 505, minLen: 2200, opening: "روي عن الإمام الحسن العسكري عليه السلام في صلوات أيام الأسبوع", closing: "واقض حوائجي للدنيا والآخرة برحمتك يا أرحم الراحمين" },
  { id: 526, minLen: 550, opening: "بسم الله النور، بسم الله نور النور، بسم الله نور على نور", closing: "وعلى السراء والضراء مشكور، وصلى الله على سيدنا محمد وآله الطاهرين" },
  { id: 527, minLen: 400, opening: "روي عن الإمام الصادق عليه السلام أنه كان إذا حم يحل أزرار قميصه", closing: "أعوذ بالله العظيم من شر كل عرق نعار، ومن شر حر النار" },
  { id: 528, minLen: 420, opening: "روي عن الإمام الباقر عليه السلام للحمى أنه يكتب على ثلاث ورقات", closing: "ألا له الخلق والأمر تبارك الله رب العالمين" },
  { id: 532, minLen: 600, opening: "أفحسبتم أنما خلقناكم عبثا وأنكم إلينا لا ترجعون", closing: "ويؤذن في أذنه اليمنى ويقام في أذنه اليسرى، فإنها تزول عنه بإذن الله تعالى" },
  { id: 549, minLen: 750, opening: "أصبحت اللهم معتصما بذمامك المنيع الذي لا يطاول ولا يحاول", closing: "من بين أيديهم سدا ومن خلفهم سدا فأغشيناهم فهم لا يبصرون" },
  { id: 620, minLen: 600, opening: "يا من أظهر الجميل وستر القبيح، يا من لم يؤاخذ بالجريرة", closing: "أن لا تشوه خلقي بالنار" },
  { id: 630, minLen: 1350, opening: "بسم الله وبالله، سددت أفواه الجن والإنس والشياطين", closing: "فسيكفيكهم الله وهو السميع العليم، وصلى الله على محمد وآله الطاهرين" },
  { id: 678, minLen: 450, opening: "ألم نشرح لك صدرك، ووضعنا عنك وزرك", closing: "فإذا فرغت فانصب، وإلى ربك فارغب" },
  { id: 688, minLen: 700, opening: "أستخير الله برحمته خيرة في عافية", closing: "ثم يستخير بالمصحف الشريف أو بالسبحة وفق الطريقة المأثورة" },
  { id: 702, minLen: 2500, opening: "يستحب في يوم عيد الفطر المبارك أعمال شريفة مأثورة", closing: "وإدخال السرور على المؤمنين وصلة الأرحام" }
];

// Wave 17: Canonical opening, closing, minimum-length, zero-fingerprint, zero-editorial-header,
// and zero-self-reference locks for all 51 remaining editorial-fingerprint active practices
const WAVE17_RESTORED_CHECKS = [
  { id: 181, minLen: 370, opening: "يستحب أن يصلي المؤمن في كل ليلة", closing: "شارك الحجاج في ثوابهم وإن لم يحج" },
  { id: 209, minLen: 890, opening: "ركعتان: يقرأ في الركعة الأولى بعد سورة", closing: "رب لا تذرني فردا وأنت خير الوارثين" },
  { id: 211, minLen: 430, opening: "روي عن النبي الأكرم صلى الله عليه", closing: "وبارك له في بدنه ورزقه بإذنه تعالى" },
  { id: 307, minLen: 450, opening: "اللهم كن لوليك الحجة بن الحسن صلواتك", closing: "والمستشهدين بين يديه، برحمتك يا أرحم الراحمين" },
  { id: 345, minLen: 280, opening: "ورد عن أهل البيت عليهم السلام أنه", closing: "على تشييع جنازته والدعاء له بالرحمة والمغفرة" },
  { id: 354, minLen: 320, opening: "اللهم إني أسألك باسمك العظيم الأعظم، يا", closing: "والمعوذتين سبع مرات مع التصدق على الفقراء" },
  { id: 355, minLen: 320, opening: "يا مخفض الجبال ومذيب الحديد لداود عليه", closing: "للمؤمنين، وصلى الله على محمد وآله الطاهرين" },
  { id: 359, minLen: 270, opening: "يضع يده على موضع الألم ويقرأ", closing: "سكن في الليل والنهار وهو السميع العليم" },
  { id: 360, minLen: 290, opening: "يمسح بيده على بطنه ويقول ثلاث مرات", closing: "فإني عبدك وابن عبديك أتقلب في قبضتك" },
  { id: 361, minLen: 350, opening: "يا فارج الهم، وكاشف الغم، يا رحمن", closing: "ببليتي، واقض حاجتي برحمتك يا أرحم الراحمين" },
  { id: 366, minLen: 440, opening: "سبحان من لا يعتدي على أهل مملكته", closing: "علينا خزائن علومك برحمتك يا أرحم الراحمين" },
  { id: 429, minLen: 360, opening: "روي عن الإمام الصادق عليه السلام أن", closing: "شقيا محي من الأشقياء وكتب من السعداء" },
  { id: 430, minLen: 270, opening: "اللهم إني أسألك بحق محمد وآل محمد", closing: "في رزقي، والشكر لك أبدا ما أبقيتني" },
  { id: 436, minLen: 670, opening: "كيفية سجدة الشكر أن يخر ساجدا لله", closing: "بكفه موضع سجوده ويمسح به وجهه وصدره" },
  { id: 437, minLen: 530, opening: "روي أن الإمام موسى بن جعفر الكاظم", closing: "إني ظلمت نفسي فاغفر لي» ثلاث مرات" },
  { id: 441, minLen: 440, opening: "روي عن أبي عبد الله الصادق عليه", closing: "وأن تتوب علي إنك أنت التواب الرحيم" },
  { id: 459, minLen: 370, opening: "بسم الله الرحمن الرحيم، يا عزيز ذو", closing: "أمر الدنيا والآخرة، برحمتك يا أرحم الراحمين" },
  { id: 472, minLen: 270, opening: "ركعتان يقرأ في الركعة الأولى بعد سورة", closing: "قبره نورا وفسحة وسرورا إلى يوم القيامة" },
  { id: 478, minLen: 1530, opening: "الاستخارة في اللغة والشرع هي طلب الخير", closing: "له مع حسن الظن بالله والتسليم لأمره" },
  { id: 480, minLen: 1490, opening: "من كيفيات الاستخارة بالقرآن الكريم أن يتوضأ", closing: "أموره، فإن من توكل على الله كفاه" },
  { id: 483, minLen: 340, opening: "ركعتان يقرأ في الركعة الأولى بعد الفاتحة", closing: "وتفرج كربي وتقضي حاجتي يا أرحم الراحمين" },
  { id: 484, minLen: 300, opening: "أربع ركعات بتسليمتين، يقرأ في كل ركعة", closing: "عسري يسرا، إنك على كل شيء قدير" },
  { id: 487, minLen: 340, opening: "يصلي ركعتين يقرأ في كل ركعة بعد", closing: "على محمد وآل محمد وأن تقضي حاجتي" },
  { id: 504, minLen: 250, opening: "ركعتان يقرأ في كل ركعة بعد سورة", closing: "محمد وآل محمد ويسأل الله العفو والمغفرة" },
  { id: 511, minLen: 220, opening: "يضع يده على موضع الألم ويقرأ ثلاث", closing: "ما به من أذى، إنك رحيم قدير" },
  { id: 512, minLen: 590, opening: "يمسح باليد على الأذن ويقرأ أواخر سورة", closing: "ما في السماوات والأرض وهو العزيز الحكيم" },
  { id: 513, minLen: 310, opening: "يضع إصبعه على موضع الألم ويقرأ سورة", closing: "الكافي، بسم الله المعافي، اسكن بإذن الله" },
  { id: 524, minLen: 430, opening: "يقرأ للمرأة عند عسر الولادة الآيات المباركات", closing: "سهل ويسر ولادتها برحمتك يا أرحم الراحمين" },
  { id: 529, minLen: 260, opening: "قلنا يا نار كوني بردا وسلاما على", closing: "بحولك وقوتك وجبروتك يا إله الحق آمين" },
  { id: 534, minLen: 270, opening: "يقرأ عند النوم وبعد الطعام", closing: "العليم، وصلى الله على محمد وآله الطاهرين" },
  { id: 539, minLen: 280, opening: "يمسح بيده على ساقيه ويقرأ سبع مرات", closing: "كل وجع وضعف برحمتك يا أرحم الراحمين" },
  { id: 542, minLen: 290, opening: "يمسح بيده على عينيه بعد صلاة الفجر", closing: "وبصري واجعلهما الوارث مني يا أرحم الراحمين" },
  { id: 547, minLen: 340, opening: "يقرأ عند الخروج أو عند النوم آية", closing: "مستورا، فالله خير حافظا وهو أرحم الراحمين" },
  { id: 551, minLen: 330, opening: "أصبحنا وأصبح الملك لله، والحمد لله رب", closing: "يومي هذا صلاحا وأوسطه فلاحا وآخره نجاحا" },
  { id: 554, minLen: 430, opening: "بسم الله وبالله ومن الله وإلى الله", closing: "فإنه لا حول ولا قوة إلا بك" },
  { id: 560, minLen: 380, opening: "اللهم باسمك أموت وأحيا، اللهم إني أسلمت", closing: "أرسلتها فاحفظها بما تحفظ به عبادك الصالحين" },
  { id: 568, minLen: 420, opening: "بسم الله آمنت بالله، توكلت على الله", closing: "ملتك وملة رسولك صلى الله عليه وآله" },
  { id: 574, minLen: 270, opening: "اللهم تقبل مني صلاتي، وارفع درجتي، وحط", closing: "سيئاتي وتقبل حسناتي إنك أنت الغفور الرحيم" },
  { id: 595, minLen: 410, opening: "اللهم إني أسألك يا من لا تراه", closing: "عملي خواتيمه، واقض حاجتي يا أرحم الراحمين" },
  { id: 597, minLen: 350, opening: "«أسأل الله العظيم رب العرش العظيم أن", closing: "كفارة لذنوبي ورفعا لدرجاتي يا أرحم الراحمين" },
  { id: 600, minLen: 270, opening: "سبحان الملك القدوس رب الملائكة والروح، جللت", closing: "كل مخوف ومكروه برحمتك يا أرحم الراحمين" },
  { id: 622, minLen: 370, opening: "اللهم إني أسألك بكل اسم هو لك", closing: "الدنيا والآخرة، إنك على كل شيء قدير" },
  { id: 625, minLen: 590, opening: "شكا عبد الرحمن بن سيابة إلى الإمام", closing: "غني عن عذابي وأنا فقير إلى رحمتك" },
  { id: 626, minLen: 300, opening: "يا من تكفي من كل شيء ولا", closing: "نفسي، ورغبتي فيما عندك يا أرحم الراحمين" },
  { id: 633, minLen: 1000, opening: "بسم الله الرحمن الرحيم، بسم الله، إني", closing: "السلاطين والظلمة والشياطين والآفات بإذن الله تعالى" },
  { id: 641, minLen: 310, opening: "اللهم إني أسألك الثبات في الأمر، والعزيمة", closing: "وأستغفرك لما تعلم إنك أنت علام الغيوب" },
  { id: 656, minLen: 360, opening: "لا إله إلا الله الحليم الكريم، لا", closing: "هم فرجا، وارزقني من حيث لا أحتسب" },
  { id: 674, minLen: 330, opening: "يتوضأ وينام على جانبه الأيمن، ويقرأ سورة", closing: "كاذبة، نافعة غير ضارة، يا علام الغيوب" },
  { id: 681, minLen: 300, opening: "يقرأ للمرأة عند المخاض سورة القدر وسورة", closing: "واحفظها ومولودها بعافيتك ورحمتك يا أرحم الراحمين" },
  { id: 682, minLen: 540, opening: "يستحب ذبح العقيقة عن المولود في اليوم", closing: "وآل محمد وتقبل من فلان بن فلان" },
  { id: 693, minLen: 360, opening: "يستحب للمؤمن أن يكتب «بسم الله الرحمن", closing: "فيه البركة ويدفع الله عنه السوء والآفات" }
];

// 38 verified complete canonical texts (including ID 44, Dua Kumayl ID 51, Dua al-Jawshan al-Kabir ID 58,
// Dua Arafah ID 190, and Ziyarat Ashura ID 263) that carry modern punctuation/diacritic ordering
// and must be excluded from the editorial-summary fingerprint ratchet.
const VERIFIED_CANONICAL_FINGERPRINT_EXEMPT_IDS = new Set([
  10, 11, 14, 38, 44, 51, 53, 58, 59, 65, 74, 75, 100, 132, 136, 142, 150, 152, 154,
  162, 163, 164, 165, 166, 167, 168, 169, 170, 171, 190, 263, 299, 304, 306, 309,
  365, 386, 390
]);

// Non-fingerprint summary marker regexes (monotonic CI ratchets)
const NUMBERED_SUMMARY_LIST_RE = /(?:^|\n)\s*1[-.)]\s[\s\S]*?(?:\n)\s*2[-.)]\s/;
const BULLETED_OUTLINE_RE = /(?:^|\n)\s*[•\-–—]\s/;
const BIMA_YASHA_PLACEHOLDER_RE = /بما\s+(?:يشاء|يحب|يتيسر\s+من)/;
const EDITORIAL_TITLE_LINE_RE = /^(?:حرز|دعاء|صلاة|صلوات|زيارة|الزيارة|أعمال|كيفية|خطبة|تعويذ|الاستخارة|ذكر\s+صلاة|الذهاب|إذن\s+الدخول|مناجاة)(?=[\s:])[^\n]{0,110}:\s*(?:\n|$)/;
const EDITORIAL_BOOK_SELF_REF_RE = /مفاتيح\s+الجنان|الباقيات\s+الصالحات/;
const PROSE_ONLY_DIACRITIC_RATIO_THRESHOLD = 0.03;

const MIN_PRACTICE_ARABIC_TEXT_LEN = 55;
const NESTED_GUILLEMET_RE = /«[^»]*«/;
const BOILERPLATE_GUIDE_SUFFIX_RE = /بالبدء\s+بالطهارة\s+والخشوع،\s*ثم\s+الإتيان\s+بالأذكار\s+والأدعية\s+والصلوات\s+المأثورة\s+الواردة\s+في\s+النص\s+بالترتيب\s+المذكور\s+في\s+مفاتيح\s+الجنان/;
const VALID_ENTRY_KINDS = new Set(["practice", "structural_note", "reference_note"]);
const TRUNCATED_GUIDE_CLAUSE_RE = /(?:(?:^|[\s،؛:])(?:قول|قائلاً|قراءة\s+دعاء|دعاء|وقراءة|ففي|فقد|وفي|في|من|على|إلى|عن|عقب|عند\s+كل|أن\s+من|التي\s+خُ?صّ?ت|وسور|وسورة|وسورة\s+التوحيد|ودعاء|وتعظيم|وتفطير|والأسطوانة|هذا|هذه|بعطش|بإسباغ|يعترف|ويقول|عليه|عليهم|أمير|الإمام|شدة|تمام|الدنيا|ويقول\s+بعدها|غفر\s+الله|مرة\s+والتوحيد|الفاتحة|الموزعة|القدر|ثلاث|التصدق|وهي|سورة\s+التوحيد|الآيات\s+الكريمة)\s*(?:؛|،\s*مع\s+استكمال)|سبعين\s+مرة\s*،\s*مع\s+استكمال)/;

export function validateRitualGuides(datasets) {
  const errors = [];
  const { full, index } = datasets ?? loadCoreDatasets();

  const fullById = new Map(full.map(item => [item.id, item]));
  const indexById = new Map(index.map(item => [item.id, item]));

  // 1. Enforce requires_wudu: true on all audited rak'ah-prescribing practices
  for (const id of REQUIRED_WUDU_PRACTICE_IDS) {
    const item = fullById.get(id);
    if (!item) {
      errors.push(`ID ${id}: missing from data/mafatih_full.json`);
      continue;
    }
    if (item.requires_wudu !== true) {
      errors.push(`ID ${id} (${item.title}): rak'ah-prescribing practice must have requires_wudu === true`);
    }
    const idxItem = indexById.get(id);
    if (idxItem && idxItem.requires_wudu !== true) {
      errors.push(`ID ${id} (${item.title}): mafatih_index.json must mirror requires_wudu === true`);
    }
  }

  let practiceCount = 0;
  for (const item of full) {
    const id = item.id;
    const perf = typeof item.guide?.performance === "string" ? item.guide.performance : "";
    const niyyah = typeof item.guide?.niyyah === "string" ? item.guide.niyyah : "";
    const text = typeof item.arabic_text === "string" ? item.arabic_text.trim() : "";

    // 2. Reject "بحسب عنوانه" and templated boilerplate phrasing in guide.performance
    if (!VALID_ENTRY_KINDS.has(item.entry_kind)) {
      errors.push(`ID ${id}: invalid entry_kind ${JSON.stringify(item.entry_kind)}`);
    }
    if (perf.includes("بحسب عنوانه")) {
      errors.push(`ID ${id}: guide.performance contains banned meta-template phrase 'بحسب عنوانه'`);
    }
    if (BOILERPLATE_GUIDE_SUFFIX_RE.test(perf)) {
      errors.push(`ID ${id}: guide.performance contains banned boilerplate placeholder suffix`);
    }
    if (item.guide?.waking !== undefined) {
      errors.push(`ID ${id} (${item.title}): guide must not contain morning-waking boilerplate (guide.waking)`);
    }
    if (typeof item.guide?.closing === "string" && item.guide.closing.includes("سجدة الشكر")) {
      errors.push(`ID ${id} (${item.title}): guide.closing must not contain سجدة الشكر boilerplate`);
    }

    // 3. Reject malformed nested guillemets in guide strings
    if (NESTED_GUILLEMET_RE.test(perf)) {
      errors.push(`ID ${id}: guide.performance contains nested guillemets`);
    }
    if (NESTED_GUILLEMET_RE.test(niyyah)) {
      errors.push(`ID ${id}: guide.niyyah contains nested guillemets`);
    }

    // 3b. Reject truncated dangling clauses in guide.performance
    const truncGuideMatch = perf.match(TRUNCATED_GUIDE_CLAUSE_RE);
    if (truncGuideMatch) {
      errors.push(`ID ${id}: guide.performance contains truncated/dangling clause '${truncGuideMatch[0].trim()}'`);
    }

    // 3b2. Reject tautological باب «TITLE» repeating the entry's own title in guide.performance
    const rawTitle = (item.title || "").trim();
    if (rawTitle) {
      for (const babMatch of perf.matchAll(/باب\s*«([^»]+)»/g)) {
        if (babMatch[1].trim() === rawTitle) {
          errors.push(`ID ${id} (${item.title}): guide.performance contains tautological chapter reference باب «${rawTitle}»`);
        }
      }
    }

    // 3b3. Reject after_ziyarah on farewell (وداع) or narrative arrival (قدوم) titles
    const itemCleanTitle = stripArabicDiacritics(item.title || "", { stripTatweel: true });
    if (item.after_ziyarah !== undefined && /(?:وداع|قدوم)/.test(itemCleanTitle)) {
      errors.push(`ID ${id} (${item.title}): farewell/narrative arrival entry must not have after_ziyarah`);
    }

    // 3b4. Reject contradictory anytime clause on occasion-bound titles in guide.performance
    if (OCCASION_BOUND_TITLE_RE.test(itemCleanTitle) && perf.includes(CONTRADICTORY_ANYTIME_CLAUSE)) {
      errors.push(`ID ${id} (${item.title}): occasion-bound entry must not contain contradictory '${CONTRADICTORY_ANYTIME_CLAUSE}' in guide.performance`);
    }

    // 3b5. Reject duplicate al-Fatiha instruction in arabic_text or guide.performance
    const cleanTextForFatiha = stripArabicDiacritics(text, { stripTatweel: true });
    if (DUPLICATE_FATIHA_RE.test(cleanTextForFatiha) || DUPLICATE_FATIHA_RE.test(stripArabicDiacritics(perf, { stripTatweel: true }))) {
      errors.push(`ID ${id} (${item.title}): contains duplicate al-Fatiha instruction ('بعد الفاتحة سورة الفاتحة')`);
    }

    // 3b6. Reject raw weekday prefix splices in guide.niyyah
    if (WEEKLY_NIYYAH_RAW_WEEKDAY_RE.test(niyyah)) {
      errors.push(`ID ${id} (${item.title}): guide.niyyah contains raw weekday title splice (${JSON.stringify(niyyah)})`);
    }

    // 3c. Flag reference_note entries whose arabic_text opens with direct supplication invocations
    if (item.entry_kind === "reference_note" && !AUDITED_REFERENCE_NOTE_SET.has(id)) {
      const cleanOpening = stripArabicDiacritics(text, { stripTatweel: true }).trim();
      if (DIRECT_SUPPLICATION_OPENING_RE.test(cleanOpening)) {
        errors.push(`ID ${id} (${item.title}): reference_note opens with direct supplication invocation ('${cleanOpening.slice(0, 32)}') — should likely be entry_kind='practice'`);
      }
    }

    if (item.entry_kind === "practice") {
      practiceCount++;

      // 3d. Wave 11 PR A2: Reject reference-note virtue phrasing on actionable practices
      if (perf.includes("تُطالع الفضائل")) {
        errors.push(`ID ${id} (${item.title}): practice guide.performance must not contain reference-note phrasing 'تُطالع الفضائل'`);
      }

      // 4. Reject stub-length practice texts
      if (text.length < MIN_PRACTICE_ARABIC_TEXT_LEN) {
        errors.push(`ID ${id} (${item.title}): practice arabic_text too short (${text.length} < ${MIN_PRACTICE_ARABIC_TEXT_LEN} chars)`);
      }

      // 5. Catch any unflagged prayer/wudu-prescribing practice in arabic_text
      const cleanText = stripArabicDiacritics(text, { stripTatweel: true });
      if (
        item.requires_wudu !== true &&
        !RAKAH_MENTION_ONLY_IDS.has(id) &&
        item.type !== "فضائل وثواب وخواص" &&
        (RAKAH_PRESCRIPTION_RE.test(text) || RAKAH_PRESCRIPTION_RE.test(cleanText))
      ) {
        errors.push(`ID ${id} (${item.title}): prescribes prayer or wudu in arabic_text but requires_wudu !== true`);
      }

      // 5b. Bidirectional consistency between requires_wudu and guide.performance / guide.niyyah / after_ziyarah (ignoring quoted «...» titles)
      const perfWithoutQuotes = perf.replace(/«[^»]*»/g, "");
      const hasOptionalWuduOnly = GUIDE_OPTIONAL_WUDU_RE.test(perfWithoutQuotes) && !ZIYARAH_RAKAH_PHRASE_RE.test(perfWithoutQuotes);
      if (
        item.requires_wudu !== true &&
        !hasOptionalWuduOnly &&
        GUIDE_MANDATORY_WUDU_OR_PRAYER_RE.test(perfWithoutQuotes)
      ) {
        errors.push(`ID ${id} (${item.title}): guide.performance instructs wudu or ziyarah rak'ahs without optional phrasing while requires_wudu !== true`);
      }
      const niyyahWithoutQuotes = niyyah.replace(/«[^»]*»/g, "");
      const niyyahHasOptionalWuduOnly = GUIDE_OPTIONAL_WUDU_RE.test(niyyahWithoutQuotes) && !ZIYARAH_RAKAH_PHRASE_RE.test(niyyahWithoutQuotes);
      if (
        item.requires_wudu !== true &&
        !niyyahHasOptionalWuduOnly &&
        GUIDE_MANDATORY_WUDU_OR_PRAYER_RE.test(niyyahWithoutQuotes)
      ) {
        errors.push(`ID ${id} (${item.title}): guide.niyyah instructs wudu without optional phrasing while requires_wudu !== true`);
      }
      const afterZiyarah = typeof item.after_ziyarah === "string" ? item.after_ziyarah : "";
      if (
        item.requires_wudu !== true &&
        afterZiyarah &&
        GUIDE_MANDATORY_WUDU_OR_PRAYER_RE.test(afterZiyarah.replace(/«[^»]*»/g, ""))
      ) {
        errors.push(`ID ${id} (${item.title}): after_ziyarah prescribes ziyarah prayer/wudu while requires_wudu !== true`);
      }

      // 5c. Reject ركعتي الزيارة on farewell (وداع) or narrative arrival (قدوم) titles
      const cleanTitle = stripArabicDiacritics(item.title || "", { stripTatweel: true });
      if (/(?:وداع|قدوم)/.test(cleanTitle) && perf.includes("ركعتي الزيارة")) {
        errors.push(`ID ${id} (${item.title}): farewell/arrival entry must not prescribe 'ركعتي الزيارة' in guide.performance`);
      }

      // 5d. Reject post-taslim supplication instruction when arabic_text lacks a supplication
      if (POST_TASLIM_DUA_GUIDE_RE.test(perf) && !SUPPLICATION_BODY_MARKER_RE.test(cleanText)) {
        errors.push(`ID ${id} (${item.title}): guide.performance instructs post-taslim supplication but arabic_text lacks supplication text`);
      }

      // 5e. Deterministic title-to-text topic alignment check for high-signal topics
      for (const guard of TITLE_TOPIC_GUARDS) {
        if (guard.titleRe.test(cleanTitle) && !guard.bodyRe.test(cleanText)) {
          errors.push(`ID ${id} (${item.title}): title topic '${guard.label}' is not reflected in arabic_text`);
        }
      }

      // 5f. Wave 11 PR A1: Every صلوات ركعتية entry must include explicit rak'ah structure keywords in arabic_text
      if (item.type === "صلوات ركعتية" && !RAKAH_STRUCTURE_KEYWORD_RE.test(cleanText)) {
        errors.push(`ID ${id} (${item.title}): صلوات ركعتية entry must include explicit rak'ah structure keywords in arabic_text`);
      }
    }
  }

  // 6. Verify specific remediated guides and stub entries (IDs 76, 219, 412, 478)
  const item76 = fullById.get(76);
  if (item76 && !/ركعتين/.test(item76.guide?.performance || "")) {
    errors.push("ID 76: guide.performance must include the two-rak'ah prayer before the supplication");
  }

  const item219 = fullById.get(219);
  if (item219) {
    const perf219 = item219.guide?.performance || "";
    const idxGhusl = perf219.indexOf("يغتسل");
    const idxRakah = perf219.indexOf("ركعتين");
    const idxRead = perf219.indexOf("يقرأ");
    if (idxGhusl === -1 || idxRakah === -1 || idxRead === -1 || !(idxGhusl < idxRakah && idxRakah < idxRead)) {
      errors.push("ID 219: guide.performance must place ghusl and two rak'ahs before reading the ziyarah");
    }
    const az219 = item219.after_ziyarah || "";
    if (/ركعت(?:ي|ين)|صلاة/.test(az219)) {
      errors.push(`ID 219: after_ziyarah must not contradict pre-ziyarah prayer order with post-ziyarah prayer (got ${JSON.stringify(az219)})`);
    }
  }

  const item412 = fullById.get(412);
  if (item412) {
    if ((item412.arabic_text || "").trim().length < 200) {
      errors.push("ID 412: arabic_text must be remediated beyond stub length (>= 200 chars)");
    }
    if (/أعداد التكرار/.test(item412.guide?.performance || "")) {
      errors.push("ID 412: guide.performance must not reference unverified repetition counts");
    }
  }

  const item478 = fullById.get(478);
  if (item478) {
    if ((item478.arabic_text || "").trim().length < 200) {
      errors.push("ID 478: arabic_text must be remediated beyond stub length (>= 200 chars)");
    }
  }

  const item505 = fullById.get(505);
  if (item505) {
    const perf505 = item505.guide?.performance || "";
    if (!perf505.includes("وركعتان يوم الخميس") || !perf505.includes("وأربع ركعات يوم الجمعة")) {
      errors.push("ID 505: guide.performance must match arabic_text weekday rak'ah counts (2 on Thursday, 4 on Friday)");
    }
  }

  // 6b. Wave 8 classification regression checks (20 audited IDs + restored entry 543)
  for (const id of AUDITED_PRACTICE_IDS) {
    const item = fullById.get(id);
    if (!item || item.entry_kind !== "practice") {
      errors.push(`ID ${id}: audited devotional text must have entry_kind='practice' (got ${JSON.stringify(item?.entry_kind)})`);
    }
  }
  for (const id of AUDITED_REFERENCE_NOTE_IDS) {
    const item = fullById.get(id);
    if (!item || item.entry_kind !== "reference_note") {
      errors.push(`ID ${id}: audited narrative/note entry must have entry_kind='reference_note' (got ${JSON.stringify(item?.entry_kind)})`);
    }
  }
  const item543 = fullById.get(543);
  if (!item543 || item543.entry_kind !== "practice" || item543.schedule_mode === "excluded") {
    errors.push(`ID 543: valid practice must remain entry_kind='practice' without schedule_mode='excluded'`);
  }

  // 6c. Wave 8 ziyarah guide & after_ziyarah liturgical regression checks
  for (const farewellId of [227, 234]) {
    const fwItem = fullById.get(farewellId);
    if (fwItem && fwItem.after_ziyarah !== undefined) {
      errors.push(`ID ${farewellId}: farewell ziyarah entry must not have after_ziyarah`);
    }
  }
  const item47 = fullById.get(47);
  const az47 = item47?.after_ziyarah || "";
  if (
    !az47.includes("الكاظم") ||
    !az47.includes("الرضا") ||
    !az47.includes("الجواد") ||
    !az47.includes("الهادي")
  ) {
    errors.push(`ID 47: after_ziyarah must attribute all four Wednesday Imams (الكاظم، الرضا، الجواد، الهادي), got ${JSON.stringify(az47)}`);
  }
  for (const wkId of WEEKLY_AFTER_ZIYARAH_IDS) {
    const wkItem = fullById.get(wkId);
    const wkAz = wkItem?.after_ziyarah || "";
    if (!wkAz) {
      errors.push(`ID ${wkId}: weekly ziyarah missing after_ziyarah`);
    } else if (RAW_WEEKDAY_SPLICE_RE.test(wkAz) || /في\s+ختام[^،.]*:/.test(wkAz)) {
      errors.push(`ID ${wkId}: weekly after_ziyarah contains raw weekday prefix or colon splice (${JSON.stringify(wkAz)})`);
    }
  }
  const item381 = fullById.get(381);
  const perf381 = item381?.guide?.performance || "";
  if (perf381.includes("في أي وقت دون تقيد بزمان محدد") || !perf381.includes("صلاة") || !perf381.includes("الجواد")) {
    errors.push(`ID 381: guide.performance must omit contradictory anytime clause and specify recitation after Imam al-Jawad ziyarah prayer (got ${JSON.stringify(perf381)})`);
  }

  // 6c2. Wave 10 PR A2 Salat al-Mayyit (ID 342) fiqh & guide regression guard
  const item342 = fullById.get(342);
  if (!item342) {
    errors.push("ID 342 (صلاة الميت): missing from data/mafatih_full.json");
  } else {
    if (item342.type !== "آداب وأحكام") {
      errors.push(`ID 342: expected type='آداب وأحكام' (got ${JSON.stringify(item342.type)})`);
    }
    if (item342.requires_wudu !== false) {
      errors.push(`ID 342: Salat al-Mayyit must have requires_wudu=false (got ${JSON.stringify(item342.requires_wudu)})`);
    }
    const about342 = item342.about || "";
    if (!about342.includes("كفائي") || !about342.includes("خمس تكبيرات") || !about342.includes("ركوع")) {
      errors.push(`ID 342: about must state collective obligation (واجب كفائي) of 5 takbirat with no ruku'/sujud (got ${JSON.stringify(about342)})`);
    }
    const niyyah342 = item342.guide?.niyyah || "";
    if (!niyyah342.includes("يُستحب الوضوء")) {
      errors.push(`ID 342: guide.niyyah must note wudu is recommended (يُستحب الوضوء) rather than required (got ${JSON.stringify(niyyah342)})`);
    }
    if (item342.guide?.waking !== undefined) {
      errors.push("ID 342: guide must not contain morning-waking boilerplate (guide.waking)");
    }
    if ((item342.guide?.closing || "").includes("سجدة الشكر")) {
      errors.push("ID 342: guide.closing must not contain سجدة الشكر boilerplate");
    }
  }

  // 6c3. Wave 13 PR 1: Weekly Ziyarat wudu, Arabic agreement (IDs 42, 43, 46, 47), ID 300 after_ziyarah, and 5 corrected practice types
  for (let wkId = 40; wkId <= 49; wkId++) {
    const wkItem = fullById.get(wkId);
    const wkIdx = indexById.get(wkId);
    if (!wkItem || wkItem.requires_wudu !== true) {
      errors.push(`ID ${wkId}: weekly ziyarah must have requires_wudu === true`);
    }
    if (wkIdx && wkIdx.requires_wudu !== true) {
      errors.push(`ID ${wkId}: mafatih_index.json must mirror requires_wudu === true`);
    }
  }
  for (const femId of [42, 43]) {
    const perfFem = fullById.get(femId)?.guide?.performance || "";
    if (perfFem.includes("مقام المعصوم عليه السلام") || perfFem.includes("هديةً للمزور") || !perfFem.includes("عليها السلام")) {
      errors.push(`ID ${femId}: guide.performance must use feminine singular agreement for Lady Fatimah al-Zahra عليها السلام (got ${JSON.stringify(perfFem)})`);
    }
  }
  for (const plId of [46, 47]) {
    const perfPl = fullById.get(plId)?.guide?.performance || "";
    if (perfPl.includes("مقام المعصوم عليه السلام") || perfPl.includes("هديةً للمزور") || !perfPl.includes("عليهم السلام")) {
      errors.push(`ID ${plId}: guide.performance must use plural masculine agreement for multiple Imams عليهم السلام (got ${JSON.stringify(perfPl)})`);
    }
  }
  const item300 = fullById.get(300);
  if (!item300 || item300.requires_wudu !== true || !item300.after_ziyarah) {
    errors.push(`ID 300: must have requires_wudu === true and after_ziyarah matching sibling Imam Mahdi Ziyarat`);
  }
  const WAVE13_EXPECTED_TYPES = [
    [19, "أعمال ومناسك"],
    [247, "صلوات ركعتية"],
    [248, "أعمال ومناسك"],
    [300, "زيارات وإذن دخول ووداع"],
    [305, "زيارات وإذن دخول ووداع"],
    [313, "أدعية"],
    [372, "أدعية"],
    [463, "أدعية"],
    [479, "استخارة وتفاؤل"]
  ];
  // Devotional Accuracy Wave: ID 372, ID 313, ID 25, and ID 687 ritual metadata locks
  const item372 = fullById.get(372);
  if (!item372 || (item372.guide?.niyyah || "").includes("المشهد الشريف")) {
    errors.push(`ID 372: guide.niyyah must use Qiblah-facing dua phrasing without 'المشهد الشريف'`);
  }
  const item313 = fullById.get(313);
  if (!item313 || (item313.guide?.niyyah || "").includes("المشهد الشريف")) {
    errors.push(`ID 313: guide.niyyah must use dua phrasing without 'المشهد الشريف'`);
  }
  const item25 = fullById.get(25);
  const perf25 = item25?.guide?.performance || "";
  if (!perf25.includes("الفاتحة خمسين مرة") || !perf25.includes("التوحيد خمسين مرة")) {
    errors.push(`ID 25: guide.performance must specify 50x Surah al-Fatihah and 50x Surah al-Tawhid per rak'ah (got ${JSON.stringify(perf25)})`);
  }
  const item687 = fullById.get(687);
  if (!item687 || item687.requires_wudu !== false || !(item687.guide?.performance || "").includes("يُستحب الوضوء")) {
    errors.push(`ID 687: must have requires_wudu=false and optional wudu phrasing in guide.performance`);
  }
  // Wave 14: Eid al-Fitr daytime practices (ID 702) lock
  const item702 = fullById.get(702);
  if (
    !item702 ||
    item702.entry_kind !== "practice" ||
    item702.execution_window?.hijri_month !== 10 ||
    item702.execution_window?.hijri_day !== 1 ||
    item702.execution_window?.is_eve !== false ||
    item702.execution_window?.start_anchor !== "sunrise" ||
    item702.execution_window?.end_anchor !== "sunset" ||
    !(item702.citations || []).some(c => c.source_id === "iqbal_al_amal") ||
    !(item702.citations || []).some(c => c.source_id === "misbah_al_mutahajjid")
  ) {
    errors.push("ID 702 (أعمال يوم عيد الفطر): must be an Eid al-Fitr daytime practice (10-1, sunrise->sunset) with iqbal_al_amal and misbah_al_mutahajjid citations");
  }
  for (const [tId, expectedType] of WAVE13_EXPECTED_TYPES) {
    const fItem = fullById.get(tId);
    const iItem = indexById.get(tId);
    if (!fItem || fItem.type !== expectedType) {
      errors.push(`ID ${tId}: expected type=${JSON.stringify(expectedType)} in mafatih_full.json (got ${JSON.stringify(fItem?.type)})`);
    }
    if (!iItem || iItem.type !== expectedType) {
      errors.push(`ID ${tId}: expected type=${JSON.stringify(expectedType)} in mafatih_index.json (got ${JSON.stringify(iItem?.type)})`);
    }
  }

  // 6d. Wave 10 PR A1 flagship structural completeness guards & editorial-fingerprint monotonic ratchet
  const item63 = fullById.get(63);
  if (item63) {
    const clean63 = stripArabicDiacritics(item63.arabic_text || "", { stripTatweel: true });
    const refrainMatches = clean63.match(/يا وجيه(?:ا|ة) عند الله اشفع(?:ي)? لنا عند الله/g) || [];
    if (refrainMatches.length < 14) {
      errors.push(`ID 63 (دعاء التوسل): must include all 14 Masumeen intercession refrains (found ${refrainMatches.length})`);
    }
  }
  const item235 = fullById.get(235);
  if (item235) {
    const clean235 = stripArabicDiacritics(item235.arabic_text || "", { stripTatweel: true });
    if (!clean235.includes("السلام على محمد رسول الله خاتم النبيين") || !/الغدير|غدير/.test(clean235)) {
      errors.push("ID 235 (زيارة الغدير): must contain the authentic Ghadir Ziyarah opening and Ghadir testimony");
    }
    if (clean235.includes("يا أمين الله في أرضه") || clean235.includes("يا امين الله في ارضه")) {
      errors.push("ID 235 (زيارة الغدير): must not contain substituted Ziyarat Amin Allah text");
    }
  }
  const item264 = fullById.get(264);
  if (item264) {
    const raw264 = (item264.arabic_text || "").trim();
    const clean264 = stripArabicDiacritics(raw264, { stripTatweel: true });
    if (!clean264.includes("يا الله يا الله يا الله") || !clean264.includes("يا مجيب دعوة المضطرين") || raw264.length < 5500) {
      errors.push(`ID 264 (دعاء علقمة): must have canonical opening and full length >= 5500 chars (got ${raw264.length})`);
    }
  }
  const item422 = fullById.get(422);
  if (item422) {
    const clean422 = stripArabicDiacritics(item422.arabic_text || "", { stripTatweel: true });
    if (!clean422.includes("قل هو الله أحد") || !clean422.includes("ولم يكن له كفوا أحد")) {
      errors.push("ID 422 (فضيلة سورة التوحيد): must contain the complete text of Surah al-Tawhid");
    }
  }

  // 6e. Wave 11 PR A1: ID 417 deterministic four-passage Quranic check & 17 restored flagship checks
  const item417 = fullById.get(417);
  if (!item417) {
    errors.push("ID 417: missing from data/mafatih_full.json");
  } else {
    const clean417 = stripArabicDiacritics(item417.arabic_text || "", { stripTatweel: true });
    const requiredPassages = [
      { label: "Surah al-Fatiha", phrases: ["الحمد لله رب العالمين", "إياك نعبد وإياك نستعين"] },
      { label: "Ayat al-Kursi (2:255-257)", phrases: ["الله لا إله إلا هو الحي القيوم", "لا إكراه في الدين", "الله ولي الذين آمنوا"] },
      { label: "Ayat al-Shahada (3:18-19)", phrases: ["شهد الله أنه لا إله إلا هو", "إن الدين عند الله الإسلام"] },
      { label: "Ayat al-Mulk (3:26-27)", phrases: ["قل اللهم مالك الملك", "تولج الليل في النهار"] }
    ];
    for (const passage of requiredPassages) {
      for (const phrase of passage.phrases) {
        if (!clean417.includes(phrase)) {
          errors.push(`ID 417: missing ${passage.label} phrase '${phrase}' in arabic_text`);
        }
      }
    }
  }

  for (const check of WAVE11_FLAGSHIP_CHECKS) {
    const item = fullById.get(check.id);
    if (!item) {
      errors.push(`ID ${check.id}: missing restored flagship entry`);
      continue;
    }
    const rawText = (item.arabic_text || "").trim();
    const cleanText = stripArabicDiacritics(rawText, { stripTatweel: true });
    if (rawText.length < check.minLen) {
      errors.push(`ID ${check.id} (${item.title}): restored flagship text too short (${rawText.length} < ${check.minLen} chars)`);
    }
    if (!cleanText.includes(check.opening)) {
      errors.push(`ID ${check.id} (${item.title}): missing canonical opening '${check.opening}'`);
    }
    if (NUMBERED_SUMMARY_LIST_RE.test(rawText)) {
      errors.push(`ID ${check.id} (${item.title}): restored flagship must not contain numbered summary outline`);
    }
    if (BIMA_YASHA_PLACEHOLDER_RE.test(cleanText)) {
      errors.push(`ID ${check.id} (${item.title}): restored flagship must not contain 'بما يشاء' or 'بما يحب' placeholder`);
    }
  }

  // 6f. Wave 13B, Wave 14A, Wave 14B, Wave 15, Wave 16 & Wave 17: Canonical opening, closing, minimum-length, zero-fingerprint locks
  for (const check of [
    ...WAVE13B_MUNAJAT_CHECKS,
    ...WAVE13B_SEASONAL_CHECKS,
    ...WAVE14A_SEASONAL_CHECKS,
    ...WAVE14B_RESTORED_CHECKS,
    ...WAVE15_RESTORED_CHECKS,
    ...WAVE16_RESTORED_CHECKS,
    ...WAVE17_RESTORED_CHECKS
  ]) {
    const item = fullById.get(check.id);
    if (!item) {
      errors.push(`ID ${check.id}: missing restored canonical entry`);
      continue;
    }
    const rawText = (item.arabic_text || "").trim();
    const cleanText = stripArabicDiacritics(rawText, { stripTatweel: true });
    if (rawText.length < check.minLen) {
      errors.push(`ID ${check.id} (${item.title}): restored text too short (${rawText.length} < ${check.minLen} chars)`);
    }
    if (!cleanText.includes(check.opening)) {
      errors.push(`ID ${check.id} (${item.title}): missing canonical opening '${check.opening}'`);
    }
    if (!cleanText.includes(check.closing)) {
      errors.push(`ID ${check.id} (${item.title}): missing canonical closing '${check.closing}'`);
    }
    if (rawText.includes("،") && rawText.includes(".") && /[\u064E\u064F\u0650]\u0651/.test(rawText)) {
      errors.push(`ID ${check.id} (${item.title}): restored entry must not carry editorial fingerprint`);
    }
    if (EDITORIAL_TITLE_LINE_RE.test(cleanText)) {
      errors.push(`ID ${check.id} (${item.title}): restored entry must not prepend an editorial title line`);
    }
    if (EDITORIAL_BOOK_SELF_REF_RE.test(cleanText)) {
      errors.push(`ID ${check.id} (${item.title}): restored entry must not self-reference 'مفاتيح الجنان' or 'الباقيات الصالحات'`);
    }
    if (NUMBERED_SUMMARY_LIST_RE.test(rawText)) {
      errors.push(`ID ${check.id} (${item.title}): restored entry must not contain numbered summary outline`);
    }
    if (BULLETED_OUTLINE_RE.test(rawText)) {
      errors.push(`ID ${check.id} (${item.title}): restored entry must not contain bulleted summary outline`);
    }
    if (BIMA_YASHA_PLACEHOLDER_RE.test(cleanText)) {
      errors.push(`ID ${check.id} (${item.title}): restored entry must not contain 'بما يشاء', 'بما يحب', or 'بما يتيسر من' placeholder`);
    }
  }

  // 6g. Wave 13B: Anthology ID 77 verbatim parity with all 15 Whispered Prayers (IDs 78-92) in order
  const item77 = fullById.get(77);
  if (item77) {
    const text77 = (item77.arabic_text || "").trim();
    let lastPos = -1;
    for (let munajatId = 78; munajatId <= 92; munajatId++) {
      const mItem = fullById.get(munajatId);
      if (!mItem) {
        errors.push(`ID ${munajatId}: missing Whispered Prayer required for Anthology ID 77 parity`);
        continue;
      }
      const mText = (mItem.arabic_text || "").trim();
      const idx = text77.indexOf(mText, Math.max(0, lastPos));
      if (idx === -1) {
        errors.push(`ID 77 (المناجاة الخمس عشرة): does not embed Whispered Prayer ID ${munajatId} (${mItem.title}) verbatim in order`);
      } else {
        lastPos = idx + mText.length;
      }
    }
  }

  // Monotonic ratchets: cap remaining modern-punctuated editorial-fingerprint practice entries
  // (excluding the 38 verified complete canonical texts and canonical_id-excluded duplicates)
  // and non-fingerprint summary markers (numbered outlines, bulleted outlines, prose-only summaries,
  // shadda-before-vowel editorial wrappers, & 'بما يشاء'/'بما يحب' placeholders)
  // (editorial fingerprint: 217 -> 204 -> 205 -> 190 -> 182 -> 161 in Wave 13B -> 150 in Wave 14A -> 128 in Wave 14B -> 62 in Wave 15 -> 51 in Wave 16 -> 0 in Wave 17)
  // (shadda-before-vowel editorial wrappers: 15 in Wave 16 -> 0 in Wave 17)
  // (numbered summary outlines: 33 -> 11 in Wave 14A -> 0 in Wave 14B)
  // (bulleted summary outlines: 3 -> 0 in Wave 15; prose-only summaries: 5 -> 0 in Wave 15)
  const MAX_EDITORIAL_FINGERPRINT_PRACTICES = 0;
  const MAX_SHADDA_BEFORE_VOWEL_WRAPPED_PRACTICES = 0;
  const MAX_NUMBERED_SUMMARY_PRACTICES = 0;
  const MAX_BULLETED_OUTLINE_PRACTICES = 0;
  const MAX_PROSE_ONLY_PRACTICES = 0;
  const MAX_BIMA_YASHA_PRACTICES = 0;
  let editorialFingerprintCount = 0;
  let shaddaBeforeVowelWrappedCount = 0;
  let numberedSummaryCount = 0;
  let bulletedOutlineCount = 0;
  let proseOnlyCount = 0;
  let bimaYashaCount = 0;
  for (const item of full) {
    if (item.entry_kind !== "practice") continue;
    const t = typeof item.arabic_text === "string" ? item.arabic_text : "";
    const cleanT = stripArabicDiacritics(t.trim(), { stripTatweel: true });
    if (item.canonical_id === undefined) {
      if (EDITORIAL_TITLE_LINE_RE.test(cleanT)) {
        errors.push(`ID ${item.id} (${item.title}): active practice arabic_text must not prepend an editorial title line`);
      }
      if (EDITORIAL_BOOK_SELF_REF_RE.test(cleanT)) {
        errors.push(`ID ${item.id} (${item.title}): active practice arabic_text must not self-reference 'مفاتيح الجنان' or 'الباقيات الصالحات'`);
      }
    }
    if (
      item.canonical_id === undefined &&
      !VERIFIED_CANONICAL_FINGERPRINT_EXEMPT_IDS.has(item.id) &&
      t.includes("،") &&
      t.includes(".") &&
      /[\u064E\u064F\u0650]\u0651/.test(t)
    ) {
      editorialFingerprintCount++;
    }
    if (
      item.canonical_id === undefined &&
      t.includes("،") &&
      t.includes(".") &&
      /\u0651[\u064E\u064F\u0650]/.test(t) &&
      (EDITORIAL_TITLE_LINE_RE.test(cleanT) || EDITORIAL_BOOK_SELF_REF_RE.test(cleanT))
    ) {
      shaddaBeforeVowelWrappedCount++;
    }
    if (NUMBERED_SUMMARY_LIST_RE.test(t)) {
      numberedSummaryCount++;
    }
    if (BULLETED_OUTLINE_RE.test(t)) {
      bulletedOutlineCount++;
      errors.push(`ID ${item.id} (${item.title}): practice arabic_text must not contain bulleted summary outline`);
    }
    if (item.canonical_id === undefined && t.trim().length > 0) {
      const diacCount = (t.match(/[\u064B-\u0652]/g) || []).length;
      if (diacCount / t.length < PROSE_ONLY_DIACRITIC_RATIO_THRESHOLD) {
        proseOnlyCount++;
        errors.push(`ID ${item.id} (${item.title}): active practice arabic_text appears to be an unvocalized prose-only summary (${diacCount}/${t.length} diacritics)`);
      }
    }
    if (BIMA_YASHA_PLACEHOLDER_RE.test(cleanT)) {
      bimaYashaCount++;
      errors.push(`ID ${item.id} (${item.title}): practice arabic_text must not contain 'بما يشاء', 'بما يحب', or 'بما يتيسر من' placeholder`);
    }
  }
  if (editorialFingerprintCount > MAX_EDITORIAL_FINGERPRINT_PRACTICES) {
    errors.push(`Editorial-fingerprint practice count regressed (${editorialFingerprintCount} > ${MAX_EDITORIAL_FINGERPRINT_PRACTICES})`);
  }
  if (shaddaBeforeVowelWrappedCount > MAX_SHADDA_BEFORE_VOWEL_WRAPPED_PRACTICES) {
    errors.push(`Shadda-before-vowel editorial wrapper practice count regressed (${shaddaBeforeVowelWrappedCount} > ${MAX_SHADDA_BEFORE_VOWEL_WRAPPED_PRACTICES})`);
  }
  if (numberedSummaryCount > MAX_NUMBERED_SUMMARY_PRACTICES) {
    errors.push(`Numbered-summary practice count regressed (${numberedSummaryCount} > ${MAX_NUMBERED_SUMMARY_PRACTICES})`);
  }
  if (bulletedOutlineCount > MAX_BULLETED_OUTLINE_PRACTICES) {
    errors.push(`Bulleted-outline practice count regressed (${bulletedOutlineCount} > ${MAX_BULLETED_OUTLINE_PRACTICES})`);
  }
  if (proseOnlyCount > MAX_PROSE_ONLY_PRACTICES) {
    errors.push(`Prose-only summary practice count regressed (${proseOnlyCount} > ${MAX_PROSE_ONLY_PRACTICES})`);
  }
  if (bimaYashaCount > MAX_BIMA_YASHA_PRACTICES) {
    errors.push(`'بما يشاء'/'بما يحب' placeholder practice count regressed (${bimaYashaCount} > ${MAX_BIMA_YASHA_PRACTICES})`);
  }

  // 7. Verify Salat al-Watirah seated posture (no standing phrases in watira steps)
  const STANDING_PHRASE_RE = /الوقوف|واقفاً|القيام/;
  const seatedSteps = WorshipSchedule.buildPrayerSteps2Rak("ما تيسر من القرآن", "سورة التوحيد", true, true);
  for (const step of seatedSteps) {
    if (STANDING_PHRASE_RE.test(step.text || "")) {
      errors.push(`Salat al-Watirah seated step '${step.title}' must not contain standing phrases (${step.text})`);
    }
  }
  const standingSteps = WorshipSchedule.buildPrayerSteps2Rak("سورة الكافرون", "سورة التوحيد", true);
  if (!STANDING_PHRASE_RE.test(standingSteps[0]?.text || "")) {
    errors.push("buildPrayerSteps2Rak default (seated=false) must preserve standing posture");
  }
  const baseDate = new Date("2026-06-15T18:00:00Z");
  const mockPt = {
    fajr: new Date("2026-06-15T03:30:00Z"),
    sunrise: new Date("2026-06-15T05:00:00Z"),
    dhuhr: new Date("2026-06-15T12:00:00Z"),
    asr: new Date("2026-06-15T15:30:00Z"),
    sunset: new Date("2026-06-15T19:00:00Z"),
    maghrib: new Date("2026-06-15T19:15:00Z"),
    isha: new Date("2026-06-15T20:15:00Z")
  };
  const mockSunnah = {
    middleOfTheNight: new Date("2026-06-15T23:15:00Z"),
    lastThirdOfTheNight: new Date("2026-06-16T01:00:00Z")
  };
  const coreStations = WorshipSchedule.buildCoreWorshipStations({
    pt: mockPt,
    sunnah: mockSunnah,
    nextFajr: new Date("2026-06-16T03:30:00Z"),
    now: baseDate
  });
  const watiraStation = coreStations.find(s => s.id === "watira");
  if (!watiraStation || !Array.isArray(watiraStation.steps) || watiraStation.steps.length < 3) {
    errors.push("buildCoreWorshipStations must include watira station with seated steps");
  } else {
    for (const step of watiraStation.steps) {
      if (STANDING_PHRASE_RE.test(step.text || "")) {
        errors.push(`watira station step '${step.title}' must omit standing phrases`);
      }
    }
  }

  return {
    name: "ritual-guides",
    ok: errors.length === 0,
    errors,
    summary: `${REQUIRED_WUDU_PRACTICE_IDS.length} rak'ah wudu flags, 0 meta-template guides, Salat al-Watirah seated posture, and ${practiceCount} non-stub practice entries verified`
  };
}

await runCli(import.meta.url, validateRitualGuides);
