import { runCli, loadCoreDatasets } from "./lib/load-data.mjs";
import WorshipSchedule from "../../assets/js/worship-schedule.js";

// Audited prayer/wudu-prescribing practices that must require wudu
const REQUIRED_WUDU_PRACTICE_IDS = [
  76, 106, 109, 111, 113, 116, 117, 119, 122, 123, 125,
  126, 130, 137, 156, 157, 158, 159, 180, 187,
  192, 195, 198, 201, 207, 219, 240, 246,
  364, 685, 686, 687, 688
];

// Entries that mention rak'ahs only descriptively (virtues/merits, burial rulings, travel/ziyarah etiquette, or overview of Istikharah types)
const RAKAH_MENTION_ONLY_IDS = new Set([212, 213, 239, 248, 266, 348, 379, 478, 665]);

const ARABIC_DIACRITICS_RE = /[\u064B-\u065F\u0670\u0640]/g;

const RAKAH_PRESCRIPTION_RE = /(?:صلاة\s+(?:ركعتين|ركعتي|أربع|ست|عشر|اثنتي|مئة|الألف|الليلة|الليالي|أول\s+الشهر|سلمان)|يُ?صلّ?ي\s+(?:فيه\s+|في\s+أسحار[^.\n]*?)?(?:ركعتين|ركعات|إحدى\s+عشرة\s+ركعة|اثنتي\s+عشرة\s+ركعة|الظهر\s+والعصر)|ركعتان\s+يقرأ|قنوت\s+صلاة\s+الوتر|بأن\s+يتوضأ\s+ويستقبل\s+القبلة)/;

// Mandatory wudu / rak'ah instructions in guide.performance (checked after stripping quoted «...» titles)
const GUIDE_MANDATORY_WUDU_OR_PRAYER_RE = /(?:ركعتي\s+الزيارة|(?:^|[،؛.\s])(?:الوضوء|توضأ|يتوضأ)(?:\s|$|[،؛.]))/;
const GUIDE_OPTIONAL_WUDU_RE = /يُ?ستحب\s+(?:الاستعداد\s+بالطهارة\s+و)?الوضوء/;
const POST_TASLIM_DUA_GUIDE_RE = /بعد\s+التسليم\s+يُ?قرأ\s+الدعاء/;
const SUPPLICATION_BODY_MARKER_RE = /(?:اللهم|ربنا|رب\s+[\u0621-\u064A]|يا\s+[\u0621-\u064A]|اسالك|أسألك|ادعوك|أدعوك|اعوذ|أعوذ)/;

// High-signal title topics that must align with at least one topical keyword in arabic_text
const TITLE_TOPIC_GUARDS = [
  { titleRe: /آداب\s+الزيارة/, bodyRe: /(?:الزيارة|زيارة|الزائر|المشهد|الحرم|القبر|السلام\s+عليك)/, label: "زيارة" },
  { titleRe: /^صلاة\s+/, bodyRe: /(?:صلاة|ركع|الفاتحة|التشهد|التسليم|القنوت|السجود|الركوع|التكبير|سبحان|اللهم|الهي|يا\s+|رب|لا\s+حول|استغفر|الحمد\s+لله|اعوذ|أعوذ|بسم\s+الله)/, label: "صلاة" },
  { titleRe: /العقيقة|عقيقة/, bodyRe: /(?:العقيقة|عقيقة|المولود|الذبح|الشاة)/, label: "عقيقة" },
  { titleRe: /الجنازة|جنازة/, bodyRe: /(?:الجنازة|جنازة|الميت|القبر|السرير|تشييع|الموت|القبور)/, label: "جنازة" },
  { titleRe: /اللحية|لحية/, bodyRe: /(?:اللحية|لحية|الشارب|حلق)/, label: "لحية" }
];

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

    if (item.entry_kind === "practice") {
      practiceCount++;

      // 4. Reject stub-length practice texts
      if (text.length < MIN_PRACTICE_ARABIC_TEXT_LEN) {
        errors.push(`ID ${id} (${item.title}): practice arabic_text too short (${text.length} < ${MIN_PRACTICE_ARABIC_TEXT_LEN} chars)`);
      }

      // 5. Catch any unflagged prayer/wudu-prescribing practice in arabic_text
      const cleanText = text.replace(ARABIC_DIACRITICS_RE, "");
      if (
        item.requires_wudu !== true &&
        !RAKAH_MENTION_ONLY_IDS.has(id) &&
        item.type !== "فضائل وثواب وخواص" &&
        (RAKAH_PRESCRIPTION_RE.test(text) || RAKAH_PRESCRIPTION_RE.test(cleanText))
      ) {
        errors.push(`ID ${id} (${item.title}): prescribes prayer or wudu in arabic_text but requires_wudu !== true`);
      }

      // 5b. Bidirectional consistency between requires_wudu and guide.performance (ignoring quoted «...» titles)
      const perfWithoutQuotes = perf.replace(/«[^»]*»/g, "");
      const hasOptionalWuduOnly = GUIDE_OPTIONAL_WUDU_RE.test(perfWithoutQuotes) && !perfWithoutQuotes.includes("ركعتي الزيارة");
      if (
        item.requires_wudu !== true &&
        !hasOptionalWuduOnly &&
        GUIDE_MANDATORY_WUDU_OR_PRAYER_RE.test(perfWithoutQuotes)
      ) {
        errors.push(`ID ${id} (${item.title}): guide.performance instructs wudu or ziyarah rak'ahs without optional phrasing while requires_wudu !== true`);
      }

      // 5c. Reject ركعتي الزيارة on farewell (وداع) or narrative arrival (قدوم) titles
      const cleanTitle = (item.title || "").replace(ARABIC_DIACRITICS_RE, "");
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
