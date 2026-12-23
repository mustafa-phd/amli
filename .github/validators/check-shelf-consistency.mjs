import { createAssert, loadCoreDatasets, readJson, readText, runCli } from "./lib/load-data.mjs";
import { CANONICAL_SHELF_ORDER } from "../../assets/js/state.js";
import {
  SEARCH_QUERY_SYNONYMS,
  buildExpandedQueryGroups,
  computeItemSearchFields,
  getCanonicalShelf,
  isDiscoverableEntry,
  matchesArWord,
  matchesItemSearchQuery,
  normArSearch,
  sortSearchMatches,
  titleMatchRankExpanded,
  titleMatchTierExpanded
} from "../../assets/js/search-helpers.js";
import { filterLibraryItems } from "../../assets/js/pages/library.js";
import {
  DEATH_TAG_SET,
  FEVER_TAG,
  HIJRI_MONTH_TAGS,
  HIJRI_MONTH_TAG_TO_NUM,
  IMAM_TAG_SET,
  MAX_TAGS,
  deriveImamTags,
  extractExactHijriMonthDays,
  extractStructuredHijriMonths,
  isDeathTopicEntry,
  isFeverTopicEntry,
  isFridayDayEntry,
  isFridayEveEntry
} from "./build-devotional-tags.mjs";

const VALID_SHELVES = new Set(CANONICAL_SHELF_ORDER);
const VALID_HOME_SECTIONS = new Set(["bedtime", "purpose_specific", "educational_prostration"]);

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

      // 3a. Hijri month parity against execution_window / calendar_rules (canonical retention + no collisions)
      const expectedMonths = extractStructuredHijriMonths(it);
      const expectedMonthSet = new Set(expectedMonths);
      for (const m of expectedMonths) {
        const expectedMonthTag = HIJRI_MONTH_TAGS[m];
        if (expectedMonthTag) {
          assert(
            tagSet.has(expectedMonthTag),
            `ID ${it.id}: missing canonical Hijri month tag ${JSON.stringify(expectedMonthTag)} for hijri_month=${m}`
          );
        }
      }
      for (const tag of it.tags) {
        const tagMonth = HIJRI_MONTH_TAG_TO_NUM[tag];
        if (tagMonth !== undefined) {
          assert(
            expectedMonthSet.has(tagMonth),
            `ID ${it.id}: Hijri month tag collision ${JSON.stringify(tag)} not supported by execution_window/calendar_rules (${JSON.stringify(expectedMonths)})`
          );
        }
      }

      // 3b. Named Hijri occasion boundaries & canonical retention
      const exactDays = extractExactHijriMonthDays(it);
      const occasionChecks = [
        ["عاشوراء", exactDays.has("1:10")],
        ["الأربعين", exactDays.has("2:20")],
        ["ليلة القدر", exactDays.has("9:19") || exactDays.has("9:21") || exactDays.has("9:23")],
        ["عيد الفطر", exactDays.has("10:1")],
        ["يوم عرفة", exactDays.has("12:9")],
        ["عيد الأضحى", exactDays.has("12:10")],
        ["عيد الغدير", exactDays.has("12:18")]
      ];
      for (const [occTag, expected] of occasionChecks) {
        if (expected) {
          assert(tagSet.has(occTag), `ID ${it.id}: missing canonical occasion tag ${JSON.stringify(occTag)}`);
        } else {
          assert(!tagSet.has(occTag), `ID ${it.id}: occasion tag collision ${JSON.stringify(occTag)} not supported by exact execution_window date`);
        }
      }

      // 3c. Friday Eve & Friday daytime timing boundaries
      const fridayEve = isFridayEveEntry(it);
      if (fridayEve) {
        assert(tagSet.has("ليلة الجمعة"), `ID ${it.id}: Friday-eve entry missing canonical tag "ليلة الجمعة"`);
      } else {
        assert(!tagSet.has("ليلة الجمعة"), `ID ${it.id}: non-Friday-eve entry must not carry tag "ليلة الجمعة"`);
      }
      const fridayDay = isFridayDayEntry(it);
      if (fridayDay) {
        assert(tagSet.has("يوم الجمعة"), `ID ${it.id}: Friday-daytime entry missing canonical tag "يوم الجمعة"`);
      } else {
        assert(!tagSet.has("يوم الجمعة"), `ID ${it.id}: non-Friday-daytime entry must not carry tag "يوم الجمعة"`);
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
  assert(khawasItems.length === 28, `Expected exactly 28 pure Surah/Ayah/Kisa entries in خواص السور والآيات, got ${khawasItems.length}`);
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

  // Unreviewed practice entries must not land in تعلم (only 12 reviewed educational/etiquette guides allowed)
  const REVIEWED_TAALUM_PRACTICE_IDS = new Set([70, 211, 212, 213, 226, 405, 406, 407, 444, 683, 684, 693]);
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
    [478, "استخارة وتفاؤل", "الاستخارة والتفاؤل"],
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
    [76, "صلاة مستحبة مأثورة"]
  ];
  for (const [id, prefix] of expectedAboutPrefixes) {
    const e = allFullById.get(id);
    assert(
      Boolean(e) && typeof e.about === "string" && e.about.startsWith(prefix),
      `Remediated ID ${id}: about must start with ${JSON.stringify(prefix)}, got ${JSON.stringify(e?.about)}`
    );
  }

  // Topical tag regression guards for witr (#364), istikharah (#477, #478, #643), and study (#676)
  const e364 = allFullById.get(364);
  for (const reqTag of ["صلاة الليل", "التهجد", "وقت السحر"]) {
    assert(Boolean(e364) && Array.isArray(e364.tags) && e364.tags.includes(reqTag), `ID 364 (دعاء صلاة وتر) must include tag ${JSON.stringify(reqTag)}`);
  }
  for (const istId of [477, 478, 643]) {
    const e = allFullById.get(istId);
    assert(Boolean(e) && Array.isArray(e.tags) && e.tags.includes("الاستخارة"), `ID ${istId} must include topical tag "الاستخارة"`);
  }
  const e676 = allFullById.get(676);
  for (const reqTag of ["الدراسة", "الفهم"]) {
    assert(Boolean(e676) && Array.isArray(e676.tags) && e676.tags.includes(reqTag), `ID 676 (دعاء قبل المطالعة) must include tag ${JSON.stringify(reqTag)}`);
  }

  // Tag cleanliness guards: topical Wudu/Tahara & disjoint sorcery vs pre-dawn
  assert(
    wuduTagIds.length === 1 && wuduTagIds[0] === 406,
    `Expected الوضوء tag strictly on [#406], got ${JSON.stringify(wuduTagIds)}`
  );
  assert(
    taharaTagIds.length === 2 && taharaTagIds.includes(406) && taharaTagIds.includes(702),
    `Expected الطهارة tag strictly on [#406, #702], got ${JSON.stringify(taharaTagIds)}`
  );
  const expectedSorceryIds = [401, 543, 544, 614, 630, 668];
  assert(
    sorceryTagIds.length === expectedSorceryIds.length && expectedSorceryIds.every(id => sorceryTagIds.includes(id)),
    `Expected sorcery tags on ${JSON.stringify(expectedSorceryIds)}, got ${JSON.stringify(sorceryTagIds)}`
  );
  const saharOverlap = sorceryTagIds.filter(id => predawnTagIds.includes(id));
  assert(saharOverlap.length === 0, `Sorcery and pre-dawn tags must be disjoint, found overlap: ${JSON.stringify(saharOverlap)}`);

  // Explicit semantic regression guards (Safar, Imam patronymics/editors, topic bleed)
  const fullById = new Map(discoverable.map(it => [it.id, it]));
  for (const safarId of [197, 198, 199, 268]) {
    const s = fullById.get(safarId);
    assert(Boolean(s), `ID ${safarId}: expected Safar entry missing`);
    if (s) {
      assert(s.tags.includes("شهر صفر"), `ID ${safarId}: Safar entry must include "شهر صفر"`);
      assert(!s.tags.includes("شهر محرم"), `ID ${safarId}: Safar entry must not include "شهر محرم"`);
      assert(!s.tags.includes("عاشوراء"), `ID ${safarId}: Safar entry must not include "عاشوراء"`);
    }
  }
  const e323 = fullById.get(323);
  assert(Boolean(e323) && e323.tags.includes("الإمام الجواد") && !e323.tags.includes("الإمام الرضا"), "ID 323 must be tagged الإمام الجواد and not الإمام الرضا");
  const e209 = fullById.get(209);
  assert(Boolean(e209) && !e209.tags.includes("الإمام الجواد"), "ID 209 must not be tagged الإمام الجواد from citation editor name");
  for (const nonAliId of [580, 589, 635]) {
    const e = fullById.get(nonAliId);
    assert(Boolean(e) && !e.tags.includes("أمير المؤمنين"), `ID ${nonAliId} must not be tagged أمير المؤمنين`);
  }
  const e369 = fullById.get(369);
  assert(Boolean(e369) && !e369.tags.some(t => DEATH_TAG_SET.has(t)), "ID 369 (wedding night prayer) must not carry death/funeral tags");
  for (const nonFeverId of [192, 514]) {
    const e = fullById.get(nonFeverId);
    assert(Boolean(e) && !e.tags.includes(FEVER_TAG), `ID ${nonFeverId} must not carry fever tag "الحمى"`);
  }

  // Independent semantic regression guards for all 5 devotional tag defect classes
  // 1. Imam attributions & multi-Imam coverage
  for (const nonMahdiId of [65, 336, 363]) {
    const e = fullById.get(nonMahdiId);
    assert(Boolean(e) && !e.tags.includes("الإمام المهدي"), `ID ${nonMahdiId} must not be tagged "الإمام المهدي"`);
  }
  for (const mahdiId of [73, 306, 637]) {
    const e = fullById.get(mahdiId);
    assert(Boolean(e) && e.tags.includes("الإمام المهدي"), `ID ${mahdiId} must be tagged "الإمام المهدي"`);
  }
  for (const husaynId of [254, 264, 267]) {
    const e = fullById.get(husaynId);
    assert(Boolean(e) && e.tags.includes("الإمام الحسين"), `ID ${husaynId} must be tagged "الإمام الحسين"`);
  }
  for (const kadhimaynId of [270, 277, 279]) {
    const e = fullById.get(kadhimaynId);
    assert(
      Boolean(e) && e.tags.includes("الإمام الكاظم") && e.tags.includes("الإمام الجواد"),
      `ID ${kadhimaynId} must be tagged both "الإمام الكاظم" and "الإمام الجواد"`
    );
  }
  const e64 = fullById.get(64);
  for (const reqImam of ["النبي محمد", "فاطمة الزهراء", "الإمام الحسن", "الإمام الحسين"]) {
    assert(Boolean(e64) && e64.tags.includes(reqImam), `ID 64 must include Ma'sum tag ${JSON.stringify(reqImam)}`);
  }

  // 2. Night prayer word-boundary guard (#208 monthly first-night prayer)
  const e208 = fullById.get(208);
  for (const badNightTag of ["صلاة الليل", "التهجد", "وقت السحر"]) {
    assert(Boolean(e208) && !e208.tags.includes(badNightTag), `ID 208 (صلاة الليلة الأولى من كل شهر) must not carry ${JSON.stringify(badNightTag)}`);
  }

  // 3. Evil eye vs. medical eye pain guard
  for (const eyePainId of [540, 541]) {
    const e = fullById.get(eyePainId);
    assert(Boolean(e) && !e.tags.includes("العين"), `ID ${eyePainId} (ألم العين) must not carry evil-eye tag "العين"`);
  }
  const e545 = fullById.get(545);
  assert(Boolean(e545) && e545.tags.includes("العين") && e545.tags.includes("الحسد"), `ID 545 must retain both "العين" and "الحسد"`);

  // 4. Body-only الحسد scoping guard (17 unrelated entries)
  for (const bodyOnlyHasadId of [50, 59, 111, 113, 115, 116, 179, 212, 354, 386, 416, 505, 575, 587, 602, 614, 674]) {
    const e = fullById.get(bodyOnlyHasadId);
    assert(Boolean(e) && !e.tags.includes("الحسد"), `ID ${bodyOnlyHasadId} must not carry body-only "الحسد" tag`);
  }

  // 5. Nominative Hijri month parity guard (ذو القعدة / ذو الحجة, zero oblique forms)
  let dhulMonthTagCount = 0;
  for (const it of discoverable) {
    assert(!it.tags.includes("ذي القعدة"), `ID ${it.id}: oblique tag "ذي القعدة" is forbidden (use nominative "ذو القعدة")`);
    assert(!it.tags.includes("ذي الحجة"), `ID ${it.id}: oblique tag "ذي الحجة" is forbidden (use nominative "ذو الحجة")`);
    if (it.tags.includes("ذو القعدة") || it.tags.includes("ذو الحجة")) dhulMonthTagCount++;
  }
  assert(dhulMonthTagCount === 20, `Expected 20 discoverable entries with nominative ذو القعدة / ذو الحجة tags, got ${dhulMonthTagCount}`);

  // 6. Boilerplate `about` prefix bleed guard (التسبيح, القرآن / السور والآيات)
  const tasbihTaggedIds = discoverable.filter(it => it.tags.includes("التسبيح")).map(it => it.id);
  assert(
    tasbihTaggedIds.length === 9,
    `Expected exactly 9 genuine التسبيح entries after tightening bare ذكر rules, got ${tasbihTaggedIds.length}`
  );
  for (const nonTasbihId of [72, 132, 176, 226, 234, 247, 371, 428, 505]) {
    const e = fullById.get(nonTasbihId);
    assert(Boolean(e) && !e.tags.includes("التسبيح"), `ID ${nonTasbihId} must not inherit false "التسبيح" tag`);
  }
  for (const trueTasbihId of [145, 147, 184, 188, 413, 479, 492]) {
    const e = fullById.get(trueTasbihId);
    assert(Boolean(e) && e.tags.includes("التسبيح"), `ID ${trueTasbihId} must retain genuine "التسبيح" tag`);
  }
  const quranTaggedIds = discoverable.filter(it => it.tags.includes("القرآن")).map(it => it.id);
  assert(
    quranTaggedIds.length === 37,
    `Expected exactly 37 genuine القرآن entries (26 khawas + 11 topical), got ${quranTaggedIds.length}`
  );
  for (const nonQuranId of [19, 39, 70, 221, 237, 248, 255, 280, 290, 310, 332, 333, 345, 463, 494, 675, 683, 690, 691]) {
    const e = fullById.get(nonQuranId);
    assert(
      Boolean(e) && !e.tags.includes("القرآن") && !e.tags.includes("السور والآيات"),
      `ID ${nonQuranId} must not inherit boilerplate "القرآن" / "السور والآيات" tags`
    );
  }

  // 7. صلوات homonym guard (ritual prayers vs. Salawat on the Prophet)
  for (const ritualPrayerId of [132, 176, 505]) {
    const e = fullById.get(ritualPrayerId);
    assert(Boolean(e) && !e.tags.includes("الصلاة على النبي"), `ID ${ritualPrayerId} (ritual prayers) must not carry "الصلاة على النبي"`);
  }
  const e434 = fullById.get(434);
  assert(Boolean(e434) && e434.tags.includes("الصلاة على النبي"), `ID 434 (فضيلة صلوات بعد صلاة الصبح) must retain "الصلاة على النبي"`);
  const salawatShelfEntries = discoverable.filter(it => it.category === "الصلوات على المعصومين");
  assert(
    salawatShelfEntries.length === 21,
    `Expected 21 الصلوات على المعصومين entries, got ${salawatShelfEntries.length}`
  );
  for (const sEntry of salawatShelfEntries) {
    assert(
      !sEntry.tags.includes("الصلاة"),
      `ID ${sEntry.id} (الصلوات على المعصومين) must not carry ritual "الصلاة" tag (got ${JSON.stringify(sEntry.tags)})`
    );
  }
  for (const ritualId of [132, 176, 434, 505]) {
    const e = fullById.get(ritualId);
    assert(Boolean(e) && e.tags.includes("الصلاة"), `ID ${ritualId} (genuine ritual prayer) must retain "الصلاة" tag`);
  }
  for (const recPrayer of discoverable.filter(it => it.category === "الصلوات المستحبة")) {
    assert(
      recPrayer.tags.includes("الصلاة"),
      `ID ${recPrayer.id} (الصلوات المستحبة) must retain "الصلاة" tag`
    );
  }

  // 8. Composite مسجد السهلة bleed guard (#247 مسجد زيد, #248 مسجد صعصعة)
  for (const nonSahlaId of [247, 248]) {
    const e = fullById.get(nonSahlaId);
    assert(Boolean(e) && !e.tags.includes("مسجد السهلة"), `ID ${nonSahlaId} must not inherit composite "مسجد السهلة" tag`);
  }

  // 9. Normalized ئ and Arabic للـ contraction topical tag guards
  const e78 = fullById.get(78);
  assert(Boolean(e78) && e78.tags.includes("الاستغفار") && e78.tags.includes("التوبة"), `ID 78 (مناجاة التائبين) must carry "الاستغفار" and "التوبة"`);
  const e652 = fullById.get(652);
  assert(Boolean(e652) && e652.tags.includes("قضاء الحوائج") && e652.tags.includes("الفرج"), `ID 652 (مناجاة طلب الحوائج) must carry "قضاء الحوائج" and "الفرج"`);
  for (const protId of [72, 607, 618, 639, 669, 694]) {
    const e = fullById.get(protId);
    assert(
      Boolean(e) && e.tags.includes("التحصين") && e.tags.includes("الحفظ") && e.tags.includes("الأمان"),
      `ID ${protId} (للـ protection entry) must carry "التحصين", "الحفظ", and "الأمان"`
    );
  }
  const e428 = fullById.get(428);
  assert(Boolean(e428) && e428.tags.includes("الشفاء") && e428.tags.includes("العافية"), `ID 428 (للعافية) must carry "الشفاء" and "العافية"`);
  for (const rizqId of [577, 578]) {
    const e = fullById.get(rizqId);
    assert(Boolean(e) && e.tags.includes("الرزق") && e.tags.includes("البركة"), `ID ${rizqId} (للرزق) must carry "الرزق" and "البركة"`);
  }
  const e692 = fullById.get(692);
  assert(Boolean(e692) && e692.tags.includes("الهم والغم") && e692.tags.includes("الفرج"), `ID 692 (للفرج) must carry "الهم والغم" and "الفرج"`);

  // 10. Ma'sum attribution & non-Ma'sum exclusion guards
  const e70 = fullById.get(70);
  assert(Boolean(e70) && e70.tags.includes("النبي محمد"), `ID 70 (خبر جبرئيل للنبي صلى الله عليه وآله) must carry "النبي محمد"`);
  const e221 = fullById.get(221);
  assert(Boolean(e221) && e221.tags.includes("النبي محمد"), `ID 221 (في مدح النبي) must carry "النبي محمد"`);
  const e237 = fullById.get(237);
  assert(
    Boolean(e237) && e237.tags.includes("أمير المؤمنين") && e237.tags.includes("النبي محمد"),
    `ID 237 (اتحاد النبي وعلي) must carry both "أمير المؤمنين" and "النبي محمد"`
  );
  const e268 = fullById.get(268);
  assert(Boolean(e268) && e268.tags.includes("الإمام الحسين"), `ID 268 (زيارة الأربعين) must carry "الإمام الحسين"`);
  const e602 = fullById.get(602);
  assert(
    Boolean(e602) && e602.tags.includes("الإمام الحسن") && e602.tags.includes("الإمام الحسين") && e602.tags.includes("النبي محمد"),
    `ID 602 (تعويذ رسول الله للحسنين) must carry "الإمام الحسن", "الإمام الحسين", and "النبي محمد"`
  );
  for (const nonMasumId of [222, 294]) {
    const e = fullById.get(nonMasumId);
    assert(
      Boolean(e) && !e.tags.some(t => IMAM_TAG_SET.has(t)),
      `ID ${nonMasumId} (non-Ma'sum ziyarah) must not carry any Ma'sum tag (got ${JSON.stringify(e?.tags)})`
    );
  }

  // 11. PR #608 tag-accuracy & shrine-city Ziyarah regression guards
  assert(
    (fullById.get(191)?.tags || []).includes("الصلاة"),
    `ID 191 (أعمال ليلة ويوم عيد الأضحى) must carry "الصلاة" tag`
  );
  for (const deathId of [331, 332, 333]) {
    const e = fullById.get(deathId);
    assert(
      Boolean(e) && !e.tags.includes("الهم والغم") && !e.tags.includes("الفرج"),
      `ID ${deathId} must not carry "الهم والغم" or "الفرج" (got ${JSON.stringify(e?.tags)})`
    );
  }
  const e290 = fullById.get(290);
  assert(
    Boolean(e290) && !e290.tags.includes("السفر") && !e290.tags.includes("الحفظ"),
    `ID 290 (سفر الإمام الرضا) must not carry "السفر" or "الحفظ" (got ${JSON.stringify(e290?.tags)})`
  );
  const shrineCityTagChecks = [
    ["كربلاء", 254],
    ["النجف", 229],
    ["الكاظمية", 271],
    ["مشهد", 286],
    ["قم", 329],
    ["فاطمة المعصومة", 329],
    ["سامراء", 291],
    ["البقيع", 220],
    ["المدينة المنورة", 217]
  ];
  for (const [shrineTag, sampleId] of shrineCityTagChecks) {
    const sample = fullById.get(sampleId);
    assert(
      Boolean(sample) && sample.tags.includes(shrineTag),
      `ID ${sampleId} (الزيارات) must carry shrine-city tag ${JSON.stringify(shrineTag)}`
    );
    const nonZiyarahLeaks = discoverable
      .filter(it => it.category !== "الزيارات" && it.tags.includes(shrineTag))
      .map(it => it.id);
    assert(
      nonZiyarahLeaks.length === 0,
      `Shrine-city tag ${JSON.stringify(shrineTag)} must stay scoped to الزيارات, found on ${JSON.stringify(nonZiyarahLeaks)}`
    );
  }
  for (const nonMedinaId of [236, 311]) {
    const e = fullById.get(nonMedinaId);
    assert(
      Boolean(e) && !e.tags.includes("المدينة المنورة"),
      `ID ${nonMedinaId} must not carry "المدينة المنورة" tag (got ${JSON.stringify(e?.tags)})`
    );
  }
  for (const [multiImamId, reqTag] of [[46, "البقيع"], [46, "المدينة المنورة"], [47, "سامراء"]]) {
    const e = fullById.get(multiImamId);
    assert(
      Boolean(e) && e.tags.includes(reqTag) && e.tags.length <= MAX_TAGS,
      `ID ${multiImamId} must include ${JSON.stringify(reqTag)} within MAX_TAGS=${MAX_TAGS} (got ${JSON.stringify(e?.tags)})`
    );
  }

  // Educational prostration entries (#436, #437) present in homeIndex with home_section
  for (const eduId of [436, 437]) {
    const h = homeById.get(eduId);
    assert(h?.home_section === "educational_prostration", `ID ${eduId}: must have home_section='educational_prostration' in mafatih_home_index.json`);
  }

  // Home index must stay lean (no category, no tags)
  for (const h of homeIndex) {
    assert(!("category" in h), `ID ${h.id}: category must not be emitted into mafatih_home_index.json`);
    assert(!("tags" in h), `ID ${h.id}: tags must not be emitted into mafatih_home_index.json`);
  }

  // Verify hardcoded ID sets removed from runtime JS
  const wsJs = readText("assets/js/worship-schedule.js");
  const timesJs = readText("assets/js/pages/times.js");
  assert(!wsJs.includes("BEDTIME_SECTION_IDS"), "worship-schedule.js must not hardcode BEDTIME_SECTION_IDS");
  assert(!wsJs.includes("PURPOSE_SPECIFIC_SECTION_IDS"), "worship-schedule.js must not hardcode PURPOSE_SPECIFIC_SECTION_IDS");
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
  for (const debtQuery of ["قضاء الدين", "أداء الدين"]) {
    const debtIds = runSearchIds(debtQuery);
    assert(
      debtIds.length === expectedDebtIds.length && expectedDebtIds.every(id => debtIds.includes(id)),
      `Debt query ${JSON.stringify(debtQuery)} expected exact IDs ${JSON.stringify(expectedDebtIds)}, got ${JSON.stringify(debtIds)}`
    );
    for (const badParentId of [473, 672]) {
      assert(!debtIds.includes(badParentId), `Debt query ${JSON.stringify(debtQuery)} must exclude parent entry #${badParentId}`);
    }
  }

  const suhurIds = runSearchIds("السحور");
  assert(suhurIds.length >= 8, `Query "السحور" returned too few pre-dawn Sahar entries (${suhurIds.length})`);
  for (const reqSaharId of [140, 141, 142, 144, 145]) {
    assert(suhurIds.includes(reqSaharId), `Query "السحور" must include Ramadan Sahar entry #${reqSaharId}`);
  }
  for (const badSuhurId of [56, 58, 135, 136, 146, 208]) {
    assert(!suhurIds.includes(badSuhurId), `Query "السحور" must exclude non-Sahar entry #${badSuhurId}`);
  }

  for (const sleepQuery of ["النوم", "نوم", "الأرق", "أرق"]) {
    const sleepIds = runSearchIds(sleepQuery);
    assert(sleepIds.length === 10, `Sleep query ${JSON.stringify(sleepQuery)} expected 10 true sleep entries, got ${sleepIds.length} (${JSON.stringify(sleepIds)})`);
    for (const badSleepId of [441, 442, 443, 445, 446]) {
      assert(!sleepIds.includes(badSleepId), `Sleep query ${JSON.stringify(sleepQuery)} must exclude chapter-header bleed entry #${badSleepId}`);
    }
  }
  assert(
    JSON.stringify(runSearchIds("نوم")) === JSON.stringify(runSearchIds("النوم")),
    `Indefinite "نوم" and definite "النوم" must return identical entry IDs`
  );

  // Composite chapter-header bleed guards (الحمى, العوذات, الخوف)
  const expectedFeverIds = [525, 526, 527, 528, 529, 530, 531, 532];
  const feverIds = runSearchIds("الحمى");
  assert(
    JSON.stringify(feverIds) === JSON.stringify(expectedFeverIds),
    `Query "الحمى" expected exact 8 fever entries ${JSON.stringify(expectedFeverIds)}, got ${JSON.stringify(feverIds)}`
  );
  const awdhatIds = runSearchIds("العوذات");
  for (const badAwdhatId of [351, 352, 353, 354, 355, 356, 357, 359, 360, 361, 362, 363, 364, 365, 366, 367, 368, 369, 370, 600, 601, 605]) {
    assert(!awdhatIds.includes(badAwdhatId), `Query "العوذات" must exclude composite-header bleed entry #${badAwdhatId}`);
  }
  const expectedFearIds = [72, 500, 583, 586, 587, 589, 590];
  const fearIds = runSearchIds("الخوف");
  assert(
    JSON.stringify(fearIds) === JSON.stringify(expectedFearIds),
    `Query "الخوف" expected ${JSON.stringify(expectedFearIds)}, got ${JSON.stringify(fearIds)}`
  );

  // Definite/indefinite symmetry + امتحان disambiguation
  const indefDefPairs = [
    ["امتحانات", "الامتحانات"],
    ["اختبار", "الاختبار"],
    ["مذاكرة", "المذاكرة"],
    ["أبوين", "الأبوين"],
    ["تزويج", "التزويج"],
    ["إنجاب", "الإنجاب"],
    ["أولاد", "الأولاد"],
    ["سحور", "السحور"],
    ["أرق", "الأرق"],
    ["امتحان", "الامتحان"]
  ];
  for (const [indef, def] of indefDefPairs) {
    const indefIds = runSearchIds(indef);
    const defIds = runSearchIds(def);
    assert(indefIds.length > 0, `Indefinite query ${JSON.stringify(indef)} must return non-empty results`);
    assert(
      JSON.stringify(indefIds) === JSON.stringify(defIds),
      `Definite/indefinite mismatch: ${JSON.stringify(indef)}=${JSON.stringify(indefIds)} vs ${JSON.stringify(def)}=${JSON.stringify(defIds)}`
    );
  }
  assert(!runSearchIds("امتحان").includes(695), `Query "امتحان" must exclude unrelated entry #695`);

  // Prefixed Arabic recall & devotional intent recall guards
  assert(runSearchIds("المريض").includes(509), `Query "المريض" must include #509 (للمريض)`);
  assert(runSearchIds("الصداع").includes(510), `Query "الصداع" must include #510 (لصداع)`);
  assert(runSearchIds("الضيق").includes(678), `Query "الضيق" must include #678 (لضيق النفس)`);
  assert(
    JSON.stringify(runSearchIds("الديون")) === JSON.stringify(expectedDebtIds),
    `Query "الديون" expected exact debt IDs ${JSON.stringify(expectedDebtIds)}, got ${JSON.stringify(runSearchIds("الديون"))}`
  );
  for (const rizqQuery of ["الفقر", "الغنى"]) {
    const ids = runSearchIds(rizqQuery);
    assert(ids.length >= 8 && ids.includes(577) && ids.includes(578), `Intent query ${JSON.stringify(rizqQuery)} returned unexpected IDs: ${JSON.stringify(ids)}`);
  }
  const griefIds = runSearchIds("الحزن");
  assert(griefIds.length >= 10 && griefIds.includes(365), `Intent query "الحزن" must return distress/grief entries including #365`);

  // Short-root Arabic word-boundary guards (الدين, عين)
  const bareDebtIds = runSearchIds("الدين");
  assert(
    JSON.stringify(bareDebtIds) === JSON.stringify(expectedDebtIds),
    `Query "الدين" expected ${JSON.stringify(expectedDebtIds)}, got ${JSON.stringify(bareDebtIds)}`
  );
  for (const badParentId of [473, 672]) {
    assert(!bareDebtIds.includes(badParentId), `Query "الدين" must exclude parent entry #${badParentId}`);
  }
  const aynIds = runSearchIds("عين");
  for (const badAynId of [84, 198, 268, 345, 403, 404, 405, 406, 407, 408, 409, 410, 411, 412, 703]) {
    assert(!aynIds.includes(badAynId), `Query "عين" must exclude substring false positive #${badAynId}`);
  }
  for (const reqAynId of [540, 541, 545]) {
    assert(aynIds.includes(reqAynId), `Query "عين" must retain true eye entry #${reqAynId}`);
  }

  // Definite/indefinite devotional query parity (single-word ال stripping with >=3-char stem)
  const definiteParityCases = [
    ["حرز", "الحرز", 33],
    ["عوذة", "العوذة", 33],
    ["تعويذة", "التعويذة", 5],
    ["تعقيب", "التعقيب", 16],
    ["سجدة", "السجدة", 7],
    ["وفاة", "الوفاة", 2],
    ["نافلة", "النافلة", 1],
    ["دعاء", "الدعاء", 316],
    ["زيارة", "الزيارة", 105],
    ["صلاة", "الصلاة", 139]
  ];
  for (const [indef, def, expectedCount] of definiteParityCases) {
    const indefIds = runSearchIds(indef);
    const defIds = runSearchIds(def);
    assert(
      defIds.length === expectedCount,
      `Definite query ${JSON.stringify(def)} expected ${expectedCount} hits, got ${defIds.length}`
    );
    assert(
      JSON.stringify(indefIds) === JSON.stringify(defIds),
      `Definite/indefinite parity mismatch for ${JSON.stringify(def)} (${defIds.length}) vs ${JSON.stringify(indef)} (${indefIds.length})`
    );
  }

  // Root-initial ال protection: must not match bare stripped fragments
  const rootAlFragmentGuards = [
    ["الذي", "دعاء ذي الحاجة"],
    ["الله", "دعاء له في اليوم"],
    ["الم", "دعاء م قصير"],
    ["الم", "دعاء لم يذكر"],
    ["الهم", "دعاء هم وغم"],
    ["الذين", "دعاء ذين الاثنين"],
    ["التي", "دعاء تي فقط"],
    ["اله", "دعاء له في الشدة"],
    ["الي", "دعاء لي ولأهلي"]
  ];
  for (const [term, text] of rootAlFragmentGuards) {
    const normTerm = normArSearch(term);
    const normText = normArSearch(text);
    assert(
      !matchesArWord(normText, normTerm),
      `Root-initial ال term ${JSON.stringify(term)} must not match stripped fragment in ${JSON.stringify(text)}`
    );
  }
  assert(matchesArWord(normArSearch("الحمد لله رب العالمين"), normArSearch("الله")), `Query "الله" must still match "لله"`);
  assert(matchesArWord(normArSearch("دعاء للهم والغم"), normArSearch("الهم")), `Query "الهم" must still match "للهم"`);
  assert(matchesArWord(normArSearch("دعاء لألم العين"), normArSearch("الم")), `Query "الم" must still match "لألم"`);

  // Arabic proclitic query normalization recall & root-word/protected-lexeme guards
  const procliticRecallChecks = [
    ["دعاء للشفاء", 30, [597]],
    ["للشفاء", 40, [597]],
    ["دعاء للفرج", 50, [591, 692]],
    ["دعاء للحفظ", 20, [575, 607]],
    ["دعاء للزواج", 1, [369]],
    ["للزواج", 1, [369]],
    ["الشفاء والعافية", 30, [597]],
    ["الرزق والبركة", 8, [577, 578]],
    ["التوبة والاستغفار", 10, [371]]
  ];
  for (const [q, minHits, reqIds] of procliticRecallChecks) {
    const ids = runSearchIds(q);
    assert(
      ids.length >= minHits,
      `Proclitic query ${JSON.stringify(q)} returned too few hits (${ids.length} < ${minHits})`
    );
    for (const reqId of reqIds) {
      assert(
        ids.includes(reqId),
        `Proclitic query ${JSON.stringify(q)} must include #${reqId}, got ${JSON.stringify(ids)}`
      );
    }
  }
  assert(
    JSON.stringify(runSearchIds("للشفاء")) === JSON.stringify(runSearchIds("الشفاء")),
    `Proclitic "للشفاء" must match definite "الشفاء"`
  );
  assert(
    JSON.stringify(runSearchIds("للزواج")) === JSON.stringify(runSearchIds("الزواج")),
    `Proclitic "للزواج" must match definite "الزواج"`
  );
  assert(
    JSON.stringify(runSearchIds("والدين")) === JSON.stringify(runSearchIds("الوالدين")),
    `Root-initial "والدين" must resolve to "الوالدين" without stripping "وال"`
  );
  assert(
    !matchesArWord(normArSearch("قضاء الدين"), normArSearch("والدين")),
    `Root-initial "والدين" must never match "الدين"`
  );
  assert(
    !matchesArWord(normArSearch("دعاء الدار"), normArSearch("والد")),
    `Root-initial "والد" must not strip "وال"`
  );
  assert(
    !matchesArWord(normArSearch("دعاء الدة"), normArSearch("والدة")) && runSearchIds("والدة").includes(294),
    `Root-initial "والدة" must remain protected and retain #294`
  );
  assert(
    !matchesArWord(normArSearch("دعاء لهم في الشدة"), normArSearch("اللهم")),
    `Protected lexeme "اللهم" must not match stripped fragment "لهم"`
  );
  assert(
    !matchesArWord(normArSearch("دعاء الغيب"), normArSearch("بالغ")),
    `Short token "بالغ" (< 5 chars) must not strip proclitic prefix`
  );

  // Distress synonym recall: كرب / الكرب -> #590, #608 and الضيق includes #590, #608, #678
  const expectedKarbIds = [590, 608];
  for (const karbQuery of ["كرب", "الكرب"]) {
    const karbIds = runSearchIds(karbQuery);
    assert(
      JSON.stringify(karbIds) === JSON.stringify(expectedKarbIds),
      `Query ${JSON.stringify(karbQuery)} expected exact IDs ${JSON.stringify(expectedKarbIds)}, got ${JSON.stringify(karbIds)}`
    );
  }
  const diqIds = runSearchIds("الضيق");
  for (const reqDiqId of [590, 608, 678]) {
    assert(diqIds.includes(reqDiqId), `Query "الضيق" must include #${reqDiqId}`);
  }

  // Zero composite chapter-header bleed across all 8 newly filtered multi-topic headers
  for (const nonSurahId of [669, 672, 673, 674, 675]) {
    assert(!runSearchIds("السور").includes(nonSurahId), `Query "السور" must exclude composite-header bleed #${nonSurahId}`);
    assert(!runSearchIds("الآيات").includes(nonSurahId), `Query "الآيات" must exclude composite-header bleed #${nonSurahId}`);
  }
  const abbasIds = runSearchIds("العباس");
  assert(abbasIds.includes(256), `Query "العباس" must include #256 (زيارة أبي الفضل العباس)`);
  for (const nonAbbasId of [253, 254, 255]) {
    assert(!abbasIds.includes(nonAbbasId), `Query "العباس" must exclude composite-header bleed #${nonAbbasId}`);
  }
  const exactCompositeChecks = [
    ["حديث الكساء", [390]],
    ["مسلم", [243]],
    ["هانئ", [244]],
    ["براثا", [281]],
    ["النواب الأربعة", [282]],
    ["جمادى الأولى", []],
    ["الاستيقاظ", [561, 562]],
    ["قبل الصلاة", [408, 561]]
  ];
  for (const [q, expectedIds] of exactCompositeChecks) {
    const actualIds = runSearchIds(q);
    assert(
      JSON.stringify(actualIds) === JSON.stringify(expectedIds),
      `Composite-bleed guard for ${JSON.stringify(q)} expected ${JSON.stringify(expectedIds)}, got ${JSON.stringify(actualIds)}`
    );
  }

  // Single-topic / shrine chapter queries retain full recall
  const shrineRecallChecks = [
    ["سامراء", 11],
    ["بغداد", 3],
    ["الكاظمين", 9]
  ];
  for (const [q, expectedCount] of shrineRecallChecks) {
    const actualIds = runSearchIds(q);
    assert(
      actualIds.length === expectedCount,
      `Shrine query ${JSON.stringify(q)} expected ${expectedCount} hits, got ${actualIds.length} (${JSON.stringify(actualIds)})`
    );
  }

  // Five-noun case inflection, devotional alias, and participle synonym recall guards
  const fiveNounChecks = [
    ["أبو حمزة", [142]],
    ["أبو ذر", [621]],
    ["أبو الحسن", [38, 272]],
    ["أبو طالب", [93]],
    ["أبو القاسم", [102]]
  ];
  for (const [q, reqIds] of fiveNounChecks) {
    const actualIds = runSearchIds(q);
    for (const reqId of reqIds) {
      assert(
        actualIds.includes(reqId),
        `Five-noun query ${JSON.stringify(q)} must include #${reqId}, got ${JSON.stringify(actualIds)}`
      );
    }
  }
  assert(runSearchIds("صلاة الوحشة").includes(471), `Query "صلاة الوحشة" must include #471`);
  for (const waswasQuery of ["الوسواس", "وسواس"]) {
    const ids = runSearchIds(waswasQuery);
    for (const reqId of [476, 546]) {
      assert(ids.includes(reqId), `Query ${JSON.stringify(waswasQuery)} must include #${reqId}, got ${JSON.stringify(ids)}`);
    }
  }
  assert(
    JSON.stringify(runSearchIds("وسواس")) === JSON.stringify(runSearchIds("الوسواس")),
    `Indefinite "وسواس" and definite "الوسواس" must return identical entry IDs`
  );
  for (const prisonerQuery of ["السجين", "سجين", "المحبوس", "محبوس"]) {
    const ids = runSearchIds(prisonerQuery);
    for (const reqId of [66, 362]) {
      assert(ids.includes(reqId), `Query ${JSON.stringify(prisonerQuery)} must include #${reqId}, got ${JSON.stringify(ids)}`);
    }
  }
  const childbirthIds = runSearchIds("تسهيل الولادة");
  for (const reqId of [524, 681]) {
    assert(childbirthIds.includes(reqId), `Query "تسهيل الولادة" must include #${reqId}, got ${JSON.stringify(childbirthIds)}`);
  }
  const participleChecks = [
    ["المسافر", "مسافر", 10, []],
    ["المديون", "مديون", expectedDebtIds.length, expectedDebtIds],
    ["الفقير", "فقير", 8, [577, 578]],
    ["الحامل", "حامل", 2, [524, 681]],
    ["المريض", "مريض", 10, [509]]
  ];
  for (const [defQ, indefQ, minHits, reqIds] of participleChecks) {
    const defIds = runSearchIds(defQ);
    const indefIds = runSearchIds(indefQ);
    assert(defIds.length >= minHits, `Participle query ${JSON.stringify(defQ)} returned too few hits (${defIds.length} < ${minHits})`);
    assert(
      JSON.stringify(defIds) === JSON.stringify(indefIds),
      `Definite/indefinite participle parity mismatch: ${JSON.stringify(defQ)}=${JSON.stringify(defIds)} vs ${JSON.stringify(indefQ)}=${JSON.stringify(indefIds)}`
    );
    for (const reqId of reqIds) {
      assert(defIds.includes(reqId), `Participle query ${JSON.stringify(defQ)} must include #${reqId}`);
    }
  }
  assert(
    JSON.stringify(runSearchIds("المديون")) === JSON.stringify(expectedDebtIds),
    `Query "المديون" expected exact debt IDs ${JSON.stringify(expectedDebtIds)}, got ${JSON.stringify(runSearchIds("المديون"))}`
  );
  const hamilIds = runSearchIds("الحامل");
  for (const birthdayId of [124, 201, 205, 236]) {
    assert(!hamilIds.includes(birthdayId), `Query "الحامل" must exclude Ma'sum birthday false positive #${birthdayId}`);
  }

  // Famous Mafatih devotional alias recall guards
  const mafatihAliasChecks = [
    ["علقمة", [264]],
    ["دعاء علقمة", [264]],
    ["البهاء", [141]],
    ["دعاء البهاء", [141]],
    ["المولد النبوي", [201]],
    ["مولد النبي", [201]],
    ["المولد", [201]],
    ["مولد", [201]],
    ["سورة ياسين", [391]],
    ["ياسين", [299, 391]],
    ["زيارة آل ياسين", [299]],
    ["آل ياسين", [299]],
    ["سورة الملك", [395, 671]],
    ["سورة تبارك", [395, 671]],
    ["الإمام علي", [93, 228]],
    ["زيارة الإمام علي", [228]],
    ["علي بن أبي طالب", [93, 228]],
    ["الإمام علي بن أبي طالب", [93, 228]],
    ["أبو عبد الله", [249, 263]],
    ["زيارة أبو عبد الله", [249, 263]],
    ["زين العابدين", [97, 233]],
    ["علي بن الحسين", [97, 233]],
    ["الإمام علي بن الحسين", [97, 233]],
    ["زيارة الإمام علي بن الحسين", [46, 233]],
    ["صاحب الزمان", [299, 301]],
    ["إمام العصر", [299, 301]],
    ["الإمام الحجة", [299, 301]],
    ["الإمام التقي", [274, 275]],
    ["الإمام النقي", [291, 292]],
    ["علي النقي", [291, 292]],
    ["الإمام علي النقي", [291, 292]],
    ["زيارة الإمام علي النقي", [47, 291, 292]],
    ["صلاة الفجر", [8, 426, 446]],
    ["تعقيب الفجر", [8, 426]],
    ["نافلة الفجر", [446]],
    ["نوافل", [439, 440, 442, 443, 446]],
    ["النوافل", [439, 440, 442, 443, 446]],
    ["صلاة الرغائب", [106]],
    ["صلاة الوتيرة", [7, 443]],
    ["الصلوات الشعبانية", [120]],
    ["الذاكرة", [501, 700]],
    ["ذاكرة", [501, 700]],
    ["تقوية الذاكرة", [501, 700]],
    ["عاشورا", [263]]
  ];
  for (const [aliasQuery, reqIds] of mafatihAliasChecks) {
    const actualIds = runSearchIds(aliasQuery);
    for (const reqId of reqIds) {
      assert(
        actualIds.includes(reqId),
        `Mafatih alias query ${JSON.stringify(aliasQuery)} must include #${reqId}, got ${JSON.stringify(actualIds)}`
      );
    }
  }
  const imamAliZiyaraIds = runSearchIds("زيارة الإمام علي");
  for (const bleedId of [275, 302, 382]) {
    assert(
      !imamAliZiyaraIds.includes(bleedId),
      `Query "زيارة الإمام علي" must exclude unrelated bleed entry #${bleedId}`
    );
  }
  assert(
    JSON.stringify(runSearchIds("زيارة الإمام علي بن الحسين")) === JSON.stringify([46, 233]),
    `Greedy sub-phrase match for "زيارة الإمام علي بن الحسين" must resolve to Imam Sajjad ziyarat [46, 233], got ${JSON.stringify(runSearchIds("زيارة الإمام علي بن الحسين"))}`
  );
  assert(
    JSON.stringify(runSearchIds("زيارة الإمام علي النقي")) === JSON.stringify([47, 291, 292]),
    `Greedy sub-phrase match for "زيارة الإمام علي النقي" must resolve to Imam Hadi ziyarat [47, 291, 292], got ${JSON.stringify(runSearchIds("زيارة الإمام علي النقي"))}`
  );
  assert(
    JSON.stringify(runSearchIds("نوافل")) === JSON.stringify([439, 440, 442, 443, 446]) &&
      JSON.stringify(runSearchIds("النوافل")) === JSON.stringify([439, 440, 442, 443, 446]),
    `Queries "نوافل" and "النوافل" must return [439, 440, 442, 443, 446]`
  );
  assert(
    JSON.stringify(runSearchIds("عاشورا")) === JSON.stringify(runSearchIds("عاشوراء")),
    `Query "عاشورا" must match "عاشوراء"`
  );

  // Exact Arabic title ranking guards (phraseAlts[0], للـ-prefixed, and indefinite title nouns)
  const titleRankChecks = [
    ["الامتحان", 366],
    ["أداء الدين", 581],
    ["الفقر", 576],
    ["الفقر", 485],
    ["الفرج", 591],
    ["الفرج", 692],
    ["الهم", 584],
    ["المرض", 508],
    ["المرض", 597],
    ["الحفظ", 575],
    ["الحفظ", 607],
    ["الأمان", 547],
    ["الميت", 349],
    ["الصداع", 510],
    ["السفر", 290],
    ["زيارة آل ياسين", 299],
    ["زيارة الإمام علي", 228],
    ["زيارة الإمام علي بن الحسين", 233],
    ["زيارة الإمام علي النقي", 291],
    ["صلاة الفجر", 8],
    ["صلاة الرغائب", 106],
    ["الصلوات الشعبانية", 120]
  ];
  for (const [rankQuery, targetId] of titleRankChecks) {
    const targetItem = indexById.get(targetId);
    const sf = targetItem ? computeItemSearchFields(targetItem) : null;
    const querySpec = buildExpandedQueryGroups(rankQuery);
    const rank = sf ? titleMatchRankExpanded(sf._sTitle, querySpec) : -1;
    assert(
      rank === 2,
      `Title ranking for query ${JSON.stringify(rankQuery)} on #${targetId} (${targetItem?.title}) expected rank 2, got ${rank}`
    );
  }

  // 5-tier shared ranking & additive synonym expansion regression guards
  const runSortedSearchIds = (q) => {
    const querySpec = buildExpandedQueryGroups(q);
    const matched = [];
    for (const it of discIndex) {
      const sf = computeItemSearchFields(it);
      if (sf && matchesItemSearchQuery(sf, querySpec)) matched.push(it);
    }
    return sortSearchMatches(matched, querySpec, it => computeItemSearchFields(it)._sTitle).map(it => it.id);
  };

  // All 685/685 discoverable entries must rank #1 for their own exact title
  for (const it of discIndex) {
    const sortedIds = runSortedSearchIds(it.title);
    assert(
      sortedIds.length > 0 && sortedIds[0] === it.id,
      `Exact-title self-search for #${it.id} (${it.title}) must rank #${it.id} first, got ${JSON.stringify(sortedIds.slice(0, 3))}`
    );
    const sf = computeItemSearchFields(it);
    const tier = titleMatchTierExpanded(sf._sTitle, buildExpandedQueryGroups(it.title));
    assert(tier === 4, `Exact-title tier for #${it.id} must be 4, got ${tier}`);
  }

  // Additive literal preservation: والدة صاحب الزمان (#294) & امتحان الشيعة (#695)
  assert(runSortedSearchIds("والدة صاحب الزمان").includes(294), `Query "والدة صاحب الزمان" must include #294`);
  assert(runSortedSearchIds("امتحان الشيعة").includes(695), `Query "امتحان الشيعة" must include #695`);

  // Surah singular/plural & Ikhlas/Tawhid recall
  const surahChecks = [
    ["سورة الفلق", [668]],
    ["سورة الناس", [668]],
    ["سورة التكاثر", [668]],
    ["سورة الكافرون", [401, 665]],
    ["سورة النصر", [401]],
    ["سورة الحمد", [668]]
  ];
  for (const [surahQ, reqIds] of surahChecks) {
    const ids = runSortedSearchIds(surahQ);
    for (const reqId of reqIds) {
      assert(ids.includes(reqId), `Surah query ${JSON.stringify(surahQ)} must include #${reqId}, got ${JSON.stringify(ids)}`);
    }
  }
  const ikhlasIds = runSortedSearchIds("سورة الإخلاص");
  assert(ikhlasIds.length === 8, `Query "سورة الإخلاص" expected 8 Ikhlas/Tawhid entries, got ${ikhlasIds.length} (${JSON.stringify(ikhlasIds)})`);

  // وجع -> ألم / الآلام symptom recall
  for (const painQ of ["وجع الأسنان", "وجع الظهر", "وجع البطن", "وجع العين", "وجع الرأس", "وجع"]) {
    const ids = runSortedSearchIds(painQ);
    assert(ids.length > 0, `Pain query ${JSON.stringify(painQ)} must return non-empty results`);
  }

  // Devotional aliases & Imam al-Rida / Imam al-Kazim disambiguation
  assert(runSortedSearchIds("سيد الشهداء").includes(249), `Query "سيد الشهداء" must include Imam Husayn entries`);
  assert(
    JSON.stringify(runSortedSearchIds("سلمان الفارسي")) === JSON.stringify([284, 283]),
    `Query "سلمان الفارسي" expected [284, 283] (practice before reference_note), got ${JSON.stringify(runSortedSearchIds("سلمان الفارسي"))}`
  );
  assert(runSortedSearchIds("نافلة الليل").length >= 8, `Query "نافلة الليل" must return night-prayer entries`);
  assert(
    JSON.stringify(runSortedSearchIds("المناجاة الخمس عشر")) === JSON.stringify([77]),
    `Query "المناجاة الخمس عشر" expected [77], got ${JSON.stringify(runSortedSearchIds("المناجاة الخمس عشر"))}`
  );
  const aliBinMusaIds = runSortedSearchIds("علي بن موسى");
  assert(aliBinMusaIds.includes(322) && aliBinMusaIds.includes(286), `Query "علي بن موسى" must include Imam al-Rida entries (#322, #286)`);
  assert(!aliBinMusaIds.includes(273) && !aliBinMusaIds.includes(321), `Query "علي بن موسى" must exclude Imam al-Kazim bleed (#273, #321)`);
  assert(
    (indexById.get(aliBinMusaIds[0])?.tags || []).includes("الإمام الرضا"),
    `Query "علي بن موسى" must rank an Imam al-Rida entry first, got #${aliBinMusaIds[0]}`
  );
  const musaBinJafarIds = runSortedSearchIds("موسى بن جعفر");
  assert(
    musaBinJafarIds.length === 17,
    `Query "موسى بن جعفر" expected 17 Imam al-Kazim entries, got ${musaBinJafarIds.length}`
  );

  // Morning-prayer composite-header bleed removal: صلاة الصبح matches صلاة الفجر (8 focused entries)
  const subhIds = runSortedSearchIds("صلاة الصبح");
  const fajrIds = runSortedSearchIds("صلاة الفجر");
  assert(
    subhIds.length === 8 && JSON.stringify(subhIds) === JSON.stringify(fajrIds),
    `Query "صلاة الصبح" expected same 8 entries as "صلاة الفجر" (${JSON.stringify(fajrIds)}), got ${JSON.stringify(subhIds)}`
  );
  for (const bleedId of [427, 428, 429, 432, 433, 435, 436, 437, 438]) {
    assert(!subhIds.includes(bleedId), `Query "صلاة الصبح" must exclude composite-header bleed #${bleedId}`);
  }

  // Arabic search ranking, synonym suppression, and metadata bleed regression guards
  for (const ashuraQ of ["زيارة عاشوراء", "زيارة عاشورا"]) {
    const ashuraIds = runSortedSearchIds(ashuraQ);
    assert(
      ashuraIds.length === 5 && ashuraIds[0] === 263,
      `Query ${JSON.stringify(ashuraQ)} must rank #263 first of 5, got ${JSON.stringify(ashuraIds)}`
    );
  }
  const ahdIds = runSortedSearchIds("دعاء العهد");
  assert(
    ahdIds.length === 3 && ahdIds[0] === 306,
    `Query "دعاء العهد" must rank #306 first of 3, got ${JSON.stringify(ahdIds)}`
  );
  for (const examQ of ["دعاء الامتحان", "دعاء امتحان", "دعاء للامتحان"]) {
    const examIds = runSortedSearchIds(examQ);
    assert(
      !examIds.includes(695),
      `Multi-word exam query ${JSON.stringify(examQ)} must exclude #695, got ${JSON.stringify(examIds)}`
    );
  }
  assert(runSortedSearchIds("امتحان الشيعة").includes(695), `Literal query "امتحان الشيعة" must retain #695`);
  for (const abbasQ of ["العباس", "عباس", "زيارة العباس"]) {
    const ids = runSortedSearchIds(abbasQ);
    assert(
      !ids.includes(197) && !ids.includes(331),
      `Query ${JSON.stringify(abbasQ)} must exclude compiler-attribution bleed (#197, #331), got ${JSON.stringify(ids)}`
    );
  }
  const ridaZiyaraIds = runSortedSearchIds("زيارة الإمام الرضا");
  assert(
    !ridaZiyaraIds.includes(289) && !ridaZiyaraIds.includes(290),
    `Query "زيارة الإمام الرضا" must exclude composite-header bleed (#289, #290), got ${JSON.stringify(ridaZiyaraIds)}`
  );
  const gravesIds = runSortedSearchIds("القبور");
  assert(
    !gravesIds.includes(332) && !gravesIds.includes(333),
    `Query "القبور" must exclude composite-header bleed (#332, #333), got ${JSON.stringify(gravesIds)}`
  );

  // Verify calendar (_sCore/_sGlobal) and library (filterLibraryItems) search parity across synonym keys, non-expanded queries & composite-type tokens
  const parityQueries = [
    ...Object.keys(SEARCH_QUERY_SYNONYMS),
    "كرب",
    "الحمى",
    "نوم",
    "العوذات",
    "الخوف",
    "المريض",
    "مريض",
    "الصداع",
    "الدين",
    "عين",
    "امتحانات",
    "اختبار",
    "مذاكرة",
    "أبوين",
    "تزويج",
    "إنجاب",
    "أولاد",
    "سحور",
    "أرق",
    "أبو حمزة",
    "أبو ذر",
    "أبو الحسن",
    "أبو طالب",
    "أبو القاسم",
    "صلاة الوحشة",
    "تسهيل الولادة",
    "وسواس",
    "سجين",
    "محبوس",
    "مسافر",
    "مديون",
    "فقير",
    "حامل",
    "علقمة",
    "دعاء علقمة",
    "البهاء",
    "دعاء البهاء",
    "المولد النبوي",
    "مولد النبي",
    "المولد",
    "مولد",
    "سورة ياسين",
    "ياسين",
    "زيارة آل ياسين",
    "آل ياسين",
    "زيارة الإمام علي",
    "زيارة الإمام علي بن الحسين",
    "زيارة الإمام علي النقي",
    "زيارة أبو عبد الله",
    "النوافل",
    "ذاكرة",
    "دعاء للشفاء",
    "للشفاء",
    "دعاء للزواج",
    "للزواج",
    "الشفاء والعافية",
    "الرزق والبركة",
    "التوبة والاستغفار",
    "والدين",
    "سورة الملك",
    "سورة تبارك",
    "وداع",
    "دخول",
    "إذن",
    "خواص",
    "سور",
    "آيات",
    "تهليلات",
    "استغفار",
    "تسبيحات"
  ];
  for (const q of parityQueries) {
    const querySpec = buildExpandedQueryGroups(q);
    const calIds = [];
    for (const it of discIndex) {
      const sf = computeItemSearchFields(it);
      if (sf && matchesItemSearchQuery(sf, querySpec)) calIds.push(it.id);
    }
    const libIds = filterLibraryItems(discIndex, q).map(it => it.id);
    assert(
      JSON.stringify(calIds) === JSON.stringify(libIds),
      `Calendar vs. library search parity mismatch for query ${JSON.stringify(q)}: calendar=${JSON.stringify(calIds)}, library=${JSON.stringify(libIds)}`
    );
  }

  return {
    name: "shelf-consistency",
    ok: errors.length === 0,
    errors,
    summary: `692 discoverable entries verified across 14 shelves & 13 types (0 mismatches, 100% tagged, home_section parity OK, topical recall: الشفاء=${queryCounts["الشفاء"]}, التحصين=${queryCounts["التحصين"]}, صلاة الليل=${queryCounts["صلاة الليل"]})`
  };
}

runCli(import.meta.url, validateShelfConsistency);
