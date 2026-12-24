import { createAssert, loadCoreDatasets, readJson, readText, runCli } from "./lib/load-data.mjs";
import { CANONICAL_SHELF_ORDER } from "../../assets/js/state.js";
import {
  SEARCH_QUERY_SYNONYMS,
  areDeedMetaPartsEquivalent,
  buildExpandedQueryGroups,
  computeItemSearchFields,
  formatDeedMetaSubtitle,
  getCanonicalShelf,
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
    tasbihTaggedIds.length === 8,
    `Expected exactly 8 genuine التسبيح entries after excluding Istikhara shelf (#479), got ${tasbihTaggedIds.length}`
  );
  for (const nonTasbihId of [72, 132, 176, 226, 234, 247, 371, 428, 479, 505]) {
    const e = fullById.get(nonTasbihId);
    assert(Boolean(e) && !e.tags.includes("التسبيح"), `ID ${nonTasbihId} must not inherit false "التسبيح" tag`);
  }
  for (const trueTasbihId of [145, 147, 184, 188, 413, 492]) {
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
      .filter(it => it.category !== "الزيارات" && !(shrineTag === "المدينة المنورة" && it.id === 226) && it.tags.includes(shrineTag))
      .map(it => it.id);
    assert(
      nonZiyarahLeaks.length === 0,
      `Shrine-city tag ${JSON.stringify(shrineTag)} must stay scoped to الزيارات (plus #226 for المدينة المنورة), found on ${JSON.stringify(nonZiyarahLeaks)}`
    );
  }

  // 12. Round 31 devotional tagger false-positive guards, missing derivations & metadata fixes
  for (const wakeId of [561, 562]) {
    const e = fullById.get(wakeId);
    assert(Boolean(e) && !e.tags.includes("قبل النوم"), `ID ${wakeId} (waking-up dua) must not carry "قبل النوم" tag`);
  }
  for (const prophetSalawatId of [38, 120, 148, 314, 434]) {
    const e = fullById.get(prophetSalawatId);
    assert(Boolean(e) && e.tags.includes("الصلاة على النبي"), `ID ${prophetSalawatId} (Prophet salawat) must carry "الصلاة على النبي"`);
  }
  for (const imamSalawatId of [189, 251, 273, 275, 276, 303, 315, 316, 317, 318, 319, 320, 321, 322, 323, 324, 325, 326]) {
    const e = fullById.get(imamSalawatId);
    assert(Boolean(e) && !e.tags.includes("الصلاة على النبي"), `ID ${imamSalawatId} (Imam salawat/ziyarah) must not carry "الصلاة على النبي"`);
  }
  for (const worryBleedId of [583, 585, 586, 587, 588, 592, 595]) {
    const e = fullById.get(worryBleedId);
    assert(Boolean(e) && !e.tags.includes("الهم والغم"), `ID ${worryBleedId} must not carry leaked "الهم والغم" tag from composite chapter heading`);
  }
  for (const taqibBleedId of [414, 427, 435]) {
    const e = fullById.get(taqibBleedId);
    assert(Boolean(e) && !e.tags.includes("التعقيبات"), `ID ${taqibBleedId} must not carry leaked "التعقيبات" tag`);
  }
  for (const dhikrBleedId of [427, 435]) {
    const e = fullById.get(dhikrBleedId);
    assert(Boolean(e) && !e.tags.includes("الأذكار"), `ID ${dhikrBleedId} must not carry leaked "الأذكار" tag`);
  }
  for (const kufaId of [241, 242, 243, 244]) {
    const e = fullById.get(kufaId);
    assert(Boolean(e) && e.tags.includes("مسجد الكوفة"), `ID ${kufaId} must retain "مسجد الكوفة" tag`);
  }
  const e479 = fullById.get(479);
  assert(Boolean(e479) && !e479.tags.includes("التسبيح") && !e479.tags.includes("الأذكار"), `ID 479 (bead Istikhara) must not carry "التسبيح" or "الأذكار"`);
  const e231 = fullById.get(231);
  assert(Boolean(e231) && e231.tags.includes("النجف") && !e231.tags.includes("كربلاء"), `ID 231 (Najaf shrine ziyarah) must carry "النجف" without "كربلاء"`);
  const e702 = fullById.get(702);
  assert(Boolean(e702) && !e702.tags.includes("الطهارة"), `ID 702 must not carry "الطهارة" from body/about ghusl mention`);
  const expectedDerivedCalTags = [
    [95, ["شهر رجب", "مناسبات سنوية"]],
    [118, ["شهر شعبان"]],
    [129, ["شهر رمضان"]],
    [17, ["ليلة الجمعة", "يوم الجمعة"]],
    [265, ["عاشوراء"]],
    [266, ["عاشوراء"]],
    [182, ["يوم عرفة"]]
  ];
  for (const [id, reqTags] of expectedDerivedCalTags) {
    const e = fullById.get(id);
    for (const reqTag of reqTags) {
      assert(Boolean(e) && e.tags.includes(reqTag), `ID ${id} must carry derived calendar tag ${JSON.stringify(reqTag)}`);
    }
  }
  for (let munajatId = 77; munajatId <= 92; munajatId++) {
    const e = fullById.get(munajatId);
    assert(Boolean(e) && e.tags.includes("الإمام السجاد"), `ID ${munajatId} (المناجاة الخمس عشرة) must carry "الإمام السجاد"`);
  }
  for (const baqiId of [222, 223]) {
    const e = fullById.get(baqiId);
    assert(Boolean(e) && e.tags.includes("البقيع") && e.tags.includes("المدينة المنورة"), `ID ${baqiId} must carry "البقيع" and "المدينة المنورة"`);
  }
  for (const madinahId of [224, 225, 226]) {
    const e = fullById.get(madinahId);
    assert(Boolean(e) && e.tags.includes("المدينة المنورة"), `ID ${madinahId} must carry "المدينة المنورة"`);
  }
  const e269 = fullById.get(269);
  assert(Boolean(e269) && e269.tags.includes("الشفاء"), `ID 269 (التربة المقدسة) must carry "الشفاء"`);
  for (const refId of [70, 226, 422, 478, 671]) {
    const e = allFullById.get(refId);
    assert(Boolean(e) && e.entry_kind === "reference_note", `ID ${refId} must have entry_kind='reference_note'`);
  }
  const e422 = allFullById.get(422);
  assert(
    Boolean(e422) && e422.type === "فضائل وثواب وخواص" && e422.category === "خواص السور والآيات" && e422.execution_window?.recurrence === "anytime",
    `ID 422 must be reference_note in خواص السور والآيات with anytime recurrence`
  );
  const e677 = allFullById.get(677);
  assert(Boolean(e677) && e677.category === "أدعية الحوائج والفرج", `Excluded ID 677 must match canonical #661 category "أدعية الحوائج والفرج"`);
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
    { q: "دعاء الفرج", sorted: true, exactCount: 5, firstId: 73, mustInclude: [73, 65, 591, 692, 363] }
  ];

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
    ["تعقيب", "التعقيب", { exactCount: 16 }], ["سجدة", "السجدة", { exactCount: 7 }], ["وفاة", "الوفاة", { exactCount: 2 }],
    ["نافلة", "النافلة", { exactCount: 1 }], ["دعاء", "الدعاء", { exactCount: 316 }], ["زيارة", "الزيارة", { exactCount: 94 }],
    ["صلاة", "الصلاة", { exactCount: 138 }],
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
    ["الشر", "دفع شر الأعداء", true], ["الرب", "يا رب العالمين", true]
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
    const calIds = runSearchIds(q);
    const libIds = filterLibraryItems(discIndex, q).map(it => it.id);
    assert(
      JSON.stringify(calIds) === JSON.stringify(libIds),
      `Calendar vs. library search parity mismatch for query ${JSON.stringify(q)}: calendar=${JSON.stringify(calIds)}, library=${JSON.stringify(libIds)}`
    );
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

  // Tagger rules: #703 omits false الصلاة tag; #484 & #650 include الهم والغم and الفرج
  const tags703 = indexById.get(703)?.tags || [];
  assert(!tags703.includes("الصلاة"), `#703 must omit false "الصلاة" tag, got ${JSON.stringify(tags703)}`);
  for (const distressId of [484, 650]) {
    const dTags = indexById.get(distressId)?.tags || [];
    assert(
      dTags.includes("الهم والغم") && dTags.includes("الفرج"),
      `#${distressId} must include "الهم والغم" and "الفرج" tags, got ${JSON.stringify(dTags)}`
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
