import { createAssert, loadCoreDatasets, readJson, readText, runCli } from "./lib/load-data.mjs";
import { CANONICAL_SHELF_ORDER } from "../../assets/js/state.js";
import { computeItemSearchFields, getCanonicalShelf, isDiscoverableEntry, normArSearch } from "../../assets/js/search-helpers.js";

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
  "فضائل وثواب وخواص": new Set(["خواص السور والآيات", "آداب وأدعية الموت"]),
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

  for (const it of discoverable) {
    distinctTypes.add(it.type);

    // 1. Explicit canonical category
    const cat = typeof it.category === "string" ? it.category.trim() : "";
    assert(VALID_SHELVES.has(cat), `ID ${it.id}: missing or invalid category ${JSON.stringify(it.category)}`);
    assert(getCanonicalShelf(it) === cat, `ID ${it.id}: getCanonicalShelf() returned ${JSON.stringify(getCanonicalShelf(it))}, expected ${JSON.stringify(cat)}`);

    // 2. Shelf-type consistency (0 misclassifications)
    const allowed = ALLOWED_SHELVES_BY_TYPE[it.type];
    assert(Boolean(allowed), `ID ${it.id}: unknown item.type ${JSON.stringify(it.type)}`);
    if (allowed && cat) {
      assert(allowed.has(cat), `ID ${it.id}: category ${JSON.stringify(cat)} conflicts with type ${JSON.stringify(it.type)}`);
    }
    if (cat) shelfCounts.set(cat, (shelfCounts.get(cat) || 0) + 1);

    // 3. Curated non-empty deduplicated Arabic tags
    assert(Array.isArray(it.tags) && it.tags.length > 0, `ID ${it.id}: discoverable entry must have non-empty tags array`);
    if (Array.isArray(it.tags)) {
      const seen = new Set();
      for (const tag of it.tags) {
        assert(typeof tag === "string" && tag.trim().length > 0, `ID ${it.id}: tag must be non-empty string`);
        const normTag = normArSearch(tag);
        assert(!seen.has(normTag), `ID ${it.id}: duplicate normalized tag ${JSON.stringify(tag)}`);
        seen.add(normTag);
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

  // Verify topical recall via computeItemSearchFields on mafatih_index.json
  const discIndex = index.filter(isDiscoverableEntry);
  const queryCounts = {};
  for (const q of AUDIT_TOPICAL_QUERIES) {
    const tokens = normArSearch(q).split(" ");
    let hits = 0;
    for (const it of discIndex) {
      const sf = computeItemSearchFields(it);
      if (sf && tokens.every(tok => sf._sGlobal.includes(tok))) hits++;
    }
    queryCounts[q] = hits;
    assert(hits >= 4, `Topical query ${JSON.stringify(q)} returned too few hits (${hits})`);
  }

  return {
    name: "shelf-consistency",
    ok: errors.length === 0,
    errors,
    summary: `685 discoverable entries verified across 14 shelves & 13 types (0 mismatches, 100% tagged, home_section parity OK, topical recall: الشفاء=${queryCounts["الشفاء"]}, التحصين=${queryCounts["التحصين"]}, صلاة الليل=${queryCounts["صلاة الليل"]})`
  };
}

runCli(import.meta.url, validateShelfConsistency);
