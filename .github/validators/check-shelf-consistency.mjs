import { createAssert, loadCoreDatasets, readJson, readText, runCli } from "./lib/load-data.mjs";
import { CANONICAL_SHELF_ORDER } from "../../assets/js/state.js";
import {
  SEARCH_QUERY_SYNONYMS,
  buildExpandedQueryGroups,
  computeItemSearchFields,
  getCanonicalShelf,
  isDiscoverableEntry,
  matchesItemSearchQuery,
  normArSearch
} from "../../assets/js/search-helpers.js";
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

const SURAH_KISA_TITLE_RE = /^(?:سورة|حديث الكساء|(?:فضيلة|خواص)\s+(?:قراءة\s+)?(?:سورة|سورتي|سور|بعض آيات|آية الكرسي))/;

export function validateShelfConsistency(datasets) {
  const { errors, assert } = createAssert();
  const { full, index } = datasets ?? loadCoreDatasets();
  const homeIndex = datasets?.homeIndex ?? readJson("data/mafatih_home_index.json");

  const indexById = new Map(index.map(it => [it.id, it]));
  const homeById = new Map(homeIndex.map(it => [it.id, it]));

  const discoverable = full.filter(isDiscoverableEntry);
  assert(discoverable.length === 685, `Expected 685 discoverable entries, got ${discoverable.length}`);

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

      // 3c. Friday Eve timing boundary
      const fridayEve = isFridayEveEntry(it);
      if (fridayEve) {
        assert(tagSet.has("ليلة الجمعة"), `ID ${it.id}: Friday-eve entry missing canonical tag "ليلة الجمعة"`);
      } else {
        assert(!tagSet.has("ليلة الجمعة"), `ID ${it.id}: non-Friday-eve entry must not carry tag "ليلة الجمعة"`);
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
  assert(khawasItems.length === 26, `Expected exactly 26 pure Surah/Ayah/Kisa entries in خواص السور والآيات, got ${khawasItems.length}`);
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
  for (const id of [544, 546, 547, 65, 66, 71, 72, 377, 476]) {
    assert(allFullById.get(id)?.category === "أدعية الحوائج والفرج", `ID ${id}: protection/needs/relief dua must be in أدعية الحوائج والفرج`);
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

  for (const sleepQuery of ["النوم", "الأرق"]) {
    const sleepIds = runSearchIds(sleepQuery);
    assert(sleepIds.length === 10, `Sleep query ${JSON.stringify(sleepQuery)} expected 10 true sleep entries, got ${sleepIds.length} (${JSON.stringify(sleepIds)})`);
    for (const badSleepId of [441, 442, 443, 445, 446]) {
      assert(!sleepIds.includes(badSleepId), `Sleep query ${JSON.stringify(sleepQuery)} must exclude chapter-header bleed entry #${badSleepId}`);
    }
  }

  // Verify calendar (_sCore/_sGlobal) and library (+ type/subtitle/category) search parity across all 26 synonym keys
  for (const synKey of Object.keys(SEARCH_QUERY_SYNONYMS)) {
    const querySpec = buildExpandedQueryGroups(synKey);
    const calIds = [];
    const libIds = [];
    for (const it of discIndex) {
      const sf = computeItemSearchFields(it);
      if (sf && matchesItemSearchQuery(sf, querySpec)) calIds.push(it.id);
      const extraParts = [it.type, it.subtitle, it.category].filter(v => typeof v === "string" && v.trim());
      const extraNorm = extraParts.length ? normArSearch(extraParts.join(" ")) : "";
      if (sf && matchesItemSearchQuery(sf, querySpec, extraNorm, extraNorm)) libIds.push(it.id);
    }
    assert(
      JSON.stringify(calIds) === JSON.stringify(libIds),
      `Calendar vs. library search parity mismatch for synonym key ${JSON.stringify(synKey)}: calendar=${JSON.stringify(calIds)}, library=${JSON.stringify(libIds)}`
    );
  }

  return {
    name: "shelf-consistency",
    ok: errors.length === 0,
    errors,
    summary: `685 discoverable entries verified across 14 shelves & 13 types (0 mismatches, 100% tagged, home_section parity OK, topical recall: الشفاء=${queryCounts["الشفاء"]}, التحصين=${queryCounts["التحصين"]}, صلاة الليل=${queryCounts["صلاة الليل"]})`
  };
}

runCli(import.meta.url, validateShelfConsistency);
