import { createAssert, loadCoreDatasets, readJson, readText, runCli } from "./lib/load-data.mjs";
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
} from "./build-devotional-tags.mjs";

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
  "آداب وأحكام": new Set(["تعلم", "آداب وأدعية الموت", "أعمال ومناسك"]),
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

const SURAH_KISA_TITLE_RE = /^(?:سورة|حديث الكساء|(?:ذكر\s+خمس\s+|خمس\s+)?آيات\s+(?:من\s+)?الاسم\s+الأعظم|(?:فضيلة|خواص)\s+(?:قراءة\s+)?(?:سورة|سورتي|سور|بعض آيات|آية الكرسي))/;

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
        assert(
          tagSet.has(calTag),
          `ID ${it.id}: missing canonical calendar tag ${JSON.stringify(calTag)}`
        );
      }
      for (const tag of it.tags) {
        if (ALL_CALENDAR_TAGS.has(tag)) {
          assert(
            expectedCalendarTags.has(tag),
            `ID ${it.id}: unsupported calendar tag ${JSON.stringify(tag)} (expected ${JSON.stringify([...expectedCalendarTags])})`
          );
        }
      }

      // 3d. Imam attribution parity (title + about only; excludes citations/book/main & patronymic collisions)
      const expectedImams = new Set(deriveImamTags(it));
      for (const tag of it.tags) {
        if (IMAM_TAG_SET.has(tag)) {
          assert(
            expectedImams.has(tag),
            `ID ${it.id}: unsupported Imam tag ${JSON.stringify(tag)} (expected ${JSON.stringify([...expectedImams])})`
          );
        }
      }
      for (const imamTag of expectedImams) {
        assert(
          tagSet.has(imamTag),
          `ID ${it.id}: missing canonical Imam tag ${JSON.stringify(imamTag)}`
        );
      }

      // 3e. Sensitive topic bleed prevention (death/funeral and fever strictly scoped to category/title/about)
      const allowDeath = isDeathTopicEntry(it);
      for (const dTag of DEATH_TAG_SET) {
        if (tagSet.has(dTag)) {
          assert(
            allowDeath,
            `ID ${it.id}: sensitive death topic bleed ${JSON.stringify(dTag)} on non-death entry (category=${JSON.stringify(it.category)})`
          );
        }
      }
      if (tagSet.has(FEVER_TAG)) {
        assert(
          isFeverTopicEntry(it),
          `ID ${it.id}: sensitive fever topic bleed ${JSON.stringify(FEVER_TAG)} on non-fever entry`
        );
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
  assert(khawasItems.length === 29, `Expected exactly 29 pure Surah/Ayah/Kisa entries in خواص السور والآيات, got ${khawasItems.length}`);
  for (const k of khawasItems) {
    assert(SURAH_KISA_TITLE_RE.test(k.title || ""), `ID ${k.id}: non-Surah/Ayah/Kisa entry in خواص السور والآيات (${JSON.stringify(k.title)})`);
  }
  const allFullById = new Map(full.map(it => [it.id, it]));
  for (const id of [332, 333]) {
    assert(allFullById.get(id)?.category === "آداب وأدعية الموت", `ID ${id}: must be in آداب وأدعية الموت`);
  }
  for (const id of [596, 597, 598, 599]) {
    assert(allFullById.get(id)?.category === "أدعية الآلام والأسقام", `ID ${id}: illness chapter entry must be in أدعية الآلام والأسقام`);
  }
  assert(
    !(allFullById.get(210)?.tags || []).includes("ربيع الأول"),
    `ID 210 (عيد النيروز): solar_date rule must not emit Hijri month tag "ربيع الأول"`
  );
  assert(
    (allFullById.get(52)?.tags || []).includes("يوم الجمعة"),
    `ID 52 (دعاء العشرات): structured Friday weekday rule must emit canonical tag "يوم الجمعة"`
  );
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
    assert(
      Boolean(e) && e.type === expType && e.category === expCat,
      `ID ${id}: expected type=${JSON.stringify(expType)} and category=${JSON.stringify(expCat)}, got type=${JSON.stringify(e?.type)} category=${JSON.stringify(e?.category)}`
    );
  }

  // Unreviewed practice entries must not land in تعلم (only 10 reviewed educational/etiquette guides allowed)
  const REVIEWED_TAALUM_PRACTICE_IDS = new Set([211, 212, 213, 405, 406, 407, 444, 683, 684, 693]);
  for (const it of discoverable) {
    if (it.category === "تعلم" && it.entry_kind === "practice") {
      assert(
        REVIEWED_TAALUM_PRACTICE_IDS.has(it.id),
        `ID ${it.id}: unreviewed entry_kind='practice' entry in تعلم (${JSON.stringify(it.title)})`
      );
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
    assert(
      Boolean(e) && e.type === expType && e.category === expCat,
      `Remediated ID ${id}: expected type=${JSON.stringify(expType)} and category=${JSON.stringify(expCat)}, got type=${JSON.stringify(e?.type)} category=${JSON.stringify(e?.category)}`
    );
  }
  for (const id of [73, 197, 252, 366, 464, 465, 676]) {
    const e = allFullById.get(id);
    assert(
      Boolean(e) && e.category === "أدعية الحوائج والفرج",
      `Remediated protection/relief/study dua #${id} must be in أدعية الحوائج والفرج, got ${JSON.stringify(e?.category)}`
    );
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
    assert(
      Boolean(e) && typeof e.about === "string" && e.about.startsWith(prefix),
      `Remediated ID ${id}: about must start with ${JSON.stringify(prefix)}, got ${JSON.stringify(e?.about)}`
    );
  }

  // Tag cleanliness guards: topical Wudu/Tahara & disjoint sorcery vs pre-dawn
  assert(
    wuduTagIds.length === 1 && wuduTagIds[0] === 406,
    `Expected الوضوء tag strictly on [#406], got ${JSON.stringify(wuduTagIds)}`
  );
  assert(
    taharaTagIds.length === 1 && taharaTagIds[0] === 406,
    `Expected الطهارة tag strictly on [#406], got ${JSON.stringify(taharaTagIds)}`
  );
  const expectedSorceryIds = [401, 543, 544, 614, 630, 668];
  assert(
    sorceryTagIds.length === expectedSorceryIds.length && expectedSorceryIds.every(id => sorceryTagIds.includes(id)),
    `Expected sorcery tags on ${JSON.stringify(expectedSorceryIds)}, got ${JSON.stringify(sorceryTagIds)}`
  );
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
    { ids: [132, 176, 434, 505, 191], mustInclude: ["الصلاة"], ctx: "genuine ritual prayer" },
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
    { ids: [342, 345], source: "allFull", entryKind: "reference_note", ctx: "burial jurisprudence notes" }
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
  assert(tasbihTaggedIds.length === 11, `Expected exactly 11 genuine التسبيح entries after restoring #420/#466/#429 and excluding Istikhara shelf (#479), got ${tasbihTaggedIds.length}`);
  const item677 = allFullById.get(677);
  assert(
    Boolean(item677) && getCanonicalShelf({ ...item677, category: "" }) === "أدعية الحوائج والفرج",
    `Fallback getCanonicalShelf for #677 must resolve to أدعية الحوائج والفرج, got ${JSON.stringify(item677 ? getCanonicalShelf({ ...item677, category: "" }) : null)}`
  );
  const quranTaggedIds = discoverable.filter(it => it.tags.includes("القرآن")).map(it => it.id);
  assert(quranTaggedIds.length === 37, `Expected exactly 37 genuine القرآن entries (26 khawas + 11 topical), got ${quranTaggedIds.length}`);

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
    assert(
      nonZiyarahLeaks.length === 0,
      `Shrine-city tag ${JSON.stringify(shrineTag)} must stay scoped to الزيارات (plus #226 for المدينة المنورة), found on ${JSON.stringify(nonZiyarahLeaks)}`
    );
  }

  // Sajdah al-Shukr entries (#436, #437) present in homeIndex as all-5-prayer post-prayer deeds; #438 omitted from homeIndex
  for (const sajdaId of [436, 437]) {
    const h = homeById.get(sajdaId);
    assert(
      Boolean(h) && !h.home_section && h.execution_window?.trigger_position === "after" && Array.isArray(h.execution_window?.prayer_triggers) && h.execution_window.prayer_triggers.length === 5,
      `ID ${sajdaId}: must be an all-5-prayer post-prayer deed in mafatih_home_index.json without home_section`
    );
  }
  assert(!homeById.has(438), "ID 438 (أدعية سجدة الشكر): must be omitted from mafatih_home_index.json (reachable via end-of-reading link on #435/#436/#437)");

  // Home index must stay lean (no category, no tags)
  for (const h of homeIndex) {
    assert(!("category" in h), `ID ${h.id}: category must not be emitted into mafatih_home_index.json`);
    assert(!("tags" in h), `ID ${h.id}: tags must not be emitted into mafatih_home_index.json`);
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
  assert(
    sorceryQueryOverlap.length === 0,
    `Queries "إبطال السحر" and "وقت السحر" must return disjoint result sets, found overlap: ${JSON.stringify(sorceryQueryOverlap)}`
  );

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
    { q: "دعاء للفرج", minCount: 50, mustInclude: [591, 692] },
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
    { q: "زيارة الإمام علي بن الحسين", exactIds: [46, 233] },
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
    { q: "وعيد", sorted: true, mustExclude: [219] }
  ];
  const surahQadrIds = runSortedSearchIds("سورة القدر");
  assert(
    surahQadrIds.includes(664) && surahQadrIds.indexOf(664) < surahQadrIds.indexOf(388),
    `Query "سورة القدر" must rank #664 above single-token surahs, got ${JSON.stringify(surahQadrIds)}`
  );
  const ashuraIds = runSortedSearchIds("عاشوراء");
  assert(
    ashuraIds.includes(263) && ashuraIds.includes(267) && ashuraIds.indexOf(263) < ashuraIds.indexOf(267),
    `Query "عاشوراء" must rank #263 ahead of #267, got ${JSON.stringify(ashuraIds)}`
  );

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
    ["تعقيب", "التعقيب", { exactCount: 18 }], ["سجدة", "السجدة", { exactCount: 7 }], ["وفاة", "الوفاة", { exactCount: 2 }],
    ["نافلة", "النافلة", { exactCount: 1 }], ["دعاء", "الدعاء", { exactCount: 316 }], ["زيارة", "الزيارة", { exactCount: 93 }],
    ["صلاة", "الصلاة", { exactCount: 141 }],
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
    assert(
      matchesArWord(normArSearch(text), normArSearch(term)) === expected,
      `matchesArWord(${JSON.stringify(text)}, ${JSON.stringify(term)}) expected ${expected}`
    );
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
    assert(
      JSON.stringify(calIds) === JSON.stringify(libIds),
      `Calendar vs. library search parity mismatch for query ${JSON.stringify(q)}: calendar=${JSON.stringify(calIds)}, library=${JSON.stringify(libIds)}`
    );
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
  assert(
    matchesLibraryQuery(normArSearch("دعاء بعد صلاة زيارة عاشوراء"), getSearchQuerySpec("دعاء علقمة")) === true,
    "matchesLibraryQuery string-path must match phraseStrings synonym query 'دعاء علقمة'"
  );
  assert(
    matchesLibraryQuery(normArSearch("صلاة العشاء وتعقيباتها ونافلتها"), getSearchQuerySpec("الوتيرة")) === true,
    "matchesLibraryQuery string-path must match phraseStrings synonym query 'الوتيرة'"
  );
  assert(
    matchesLibraryQuery(normArSearch("زيارة الإمام الحسين عليه السلام"), getSearchQuerySpec("زيارة أبو عبد الله")) === true,
    "matchesLibraryQuery string-path must match tokenGroups synonym query 'زيارة أبو عبد الله'"
  );
  assert(
    matchesLibraryQuery(normArSearch("دعاء كميل"), getSearchQuerySpec("دعاء علقمة")) === false,
    "matchesLibraryQuery string-path must reject unrelated text for 'دعاء علقمة'"
  );

  // Unified deed subtitle & facet deduplication helpers
  assert(areDeedMetaPartsEquivalent("المناجاة", "مناجاة") === true, "areDeedMetaPartsEquivalent must match المناجاة/مناجاة");
  assert(areDeedMetaPartsEquivalent("أعمال ومناسك", "أعمال ومناسك") === true, "areDeedMetaPartsEquivalent must match identical strings");
  assert(areDeedMetaPartsEquivalent("أدعية الحوائج والفرج", "أدعية") === false, "areDeedMetaPartsEquivalent must distinguish distinct facets");
  assert(
    formatDeedMetaSubtitle("الأدعية المأثورة", "أدعية", { showShelf: true, showType: false }) === "الأدعية المأثورة",
    "formatDeedMetaSubtitle with showType:false must return only canonical shelf"
  );
  assert(
    formatDeedMetaSubtitle("", "أدعية", { showShelf: true, showType: false, fallback: "مفاتيح الجنان" }) === "مفاتيح الجنان",
    "formatDeedMetaSubtitle with showType:false and empty shelf must use fallback"
  );
  assert(
    formatDeedMetaSubtitle("المناجاة", "مناجاة") === "المناجاة",
    "formatDeedMetaSubtitle must deduplicate equivalent shelf and type"
  );
  const calendarJs = readText("assets/js/pages/calendar.js");
  const libraryJs = readText("assets/js/pages/library.js");
  const searchHelpersJs = readText("assets/js/search-helpers.js");
  assert(!searchHelpersJs.includes("_sCore"), "search-helpers.js must not retain redundant _sCore field");
  assert(!libraryJs.includes("coreHay"), "library.js must not retain redundant coreHay field");
  assert(
    calendarJs.includes("areDeedMetaPartsEquivalent(catF, typeF)") &&
    calendarJs.includes("formatDeedMetaSubtitle(catF, typeF)") &&
    !calendarJs.includes("`${typeF} • ${catF}`"),
    "calendar.js must deduplicate equivalent type and category facet labels via shared helpers"
  );
  assert(
    libraryJs.includes("showType: false") && !libraryJs.includes("Array.isArray(querySpec.groups)"),
    "library.js must suppress redundant type labels in type-grouped cards and remove stale querySpec.groups check"
  );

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

runCli(import.meta.url, validateShelfConsistency);
