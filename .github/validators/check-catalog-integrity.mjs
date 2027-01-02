/**
 * Consolidated Catalog Integrity & Content Quality Validator:
 * 1. Manifest SHA-256 verification (check-manifest)
 * 2. Full/Index/HomeIndex/Chunks/Deed-bundles parity (check-parity)
 * 3. Canonical duplicate & text overlap guards (check-duplicates)
 * 4. Orphaned data/ file detection & .assetsignore checks (check-orphans)
 * 5. Citations & Ritual Guides validation
 * 6. Arabic Orthography & Shelf Consistency validation
 */
import { existsSync } from "node:fs";
import {
  DETAIL_CHUNK_FIELDS,
  DETAIL_CHUNK_OMITTED_FIELDS,
  DETAIL_CHUNK_COUNT,
  DETAIL_CHUNK_STEP,
  HTML_PAGES,
  INDEX_FIELDS,
  INDEX_OMITTED_FIELDS,
  listDataShardChunks,
  loadAssetsIgnore,
  runCli,
  loadCoreDatasets,
  readJson,
  readText,
  repoPath,
  sha256Prefix32,
  walkFiles,
  createAssert,
  ARABIC_LETTER_RE,
  normalizeArabicCore,
  normalizeArabicText,
  runSourceChecks,
  stripArabicDiacritics,
  validatorResult,
  REQUIRED_MANIFEST_FILES
} from "./lib/harness.mjs";
import {
  HOME_INDEX_FIELDS,
  HOME_INDEX_OMITTED_FIELDS,
  projectHomeIndexAbout,
  projectHomeIndexTags,
  buildHomeIndex,
  buildDetailChunks,
  compactExecutionWindow,
  projectCompactCitation,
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
import { CANONICAL_SHELF_ORDER, normAr } from "../../assets/js/state.js";
import WorshipSchedule, { classifyWorshipItem } from "../../assets/js/worship-engine.js";
import { getFadilaHeading } from "../../assets/js/pages/aml.js";
import { getVerificationTier } from "../../assets/js/provenance-popover.js";
import * as WorshipStationGuides from "../../assets/js/pages/times-interactions.js";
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

const HEX32_RE = /^[0-9a-f]{32}$/;

function validateManifest(datasets) {
  const { errors, assert, check } = createAssert();
  const manifest = datasets?.manifest ?? readJson("data/catalog_manifest.json");

  if (!check(!(!manifest || typeof manifest !== "object" || Array.isArray(manifest)), "data/catalog_manifest.json must be a JSON object")) return { name: "manifest", ok: false, errors, summary: "invalid manifest root" };

  assert(!(!Number.isInteger(manifest.version) || manifest.version < 1), `data/catalog_manifest.json invalid version: ${JSON.stringify(manifest.version)}`);

  const files = manifest.files;
  if (!check(!(!files || typeof files !== "object" || Array.isArray(files)), "data/catalog_manifest.json missing 'files' object")) return { name: "manifest", ok: false, errors, summary: "missing files object" };

  const discoveredDetailChunks = listDataShardChunks("details", { stripDataPrefix: true });
  const requiredFiles = Array.from(new Set([...REQUIRED_MANIFEST_FILES, ...discoveredDetailChunks]));

  for (const required of requiredFiles) {
    assert((required in files), `data/catalog_manifest.json missing required tracked file: ${required}`);
  }

  const entries = Object.entries(files);
  for (const [fname, expectedHash] of entries) {
    if (!check(!(typeof expectedHash !== "string" || !HEX32_RE.test(expectedHash)), `data/catalog_manifest.json invalid 32-char lowercase hex hash for ${fname}: ${JSON.stringify(expectedHash)}`)) continue;
    const targetPath = repoPath("data", fname);
    if (!check(existsSync(targetPath), `data/catalog_manifest.json references missing file: data/${fname}`)) continue;
    const actualHash = sha256Prefix32(targetPath);
    assert(actualHash === expectedHash, `data/catalog_manifest.json hash mismatch for data/${fname}: expected ${expectedHash}, got ${actualHash}`);
  }

  return validatorResult("manifest", errors, `${entries.length} tracked runtime files verified (32-char SHA-256)`);
}

const INDEX_PARITY_FIELDS = INDEX_FIELDS.filter(field => field !== "id");

const CHUNK_STRING_FIELDS = ["arabic_text", "book", "part"];
const CHUNK_OPTIONAL_FIELDS = ["about", "guide", "fadila", "after_ziyarah", "primary_source_note", "subtemporal"];

const VALID_ENTRY_KINDS = new Set(["practice", "structural_note", "reference_note"]);
const VALID_REFERENCE_NOTE_TYPES = new Set([
  "فضائل وثواب وخواص",
  "سور وآيات ومرويات ومقدمات",
  "آداب وأحكام",
  "صلاة"
]);
const EXPECTED_RECLASSIFIED_REFERENCE_TYPES = new Map([
  [129, "فضائل وثواب وخواص"],
  [233, "سور وآيات ومرويات ومقدمات"],
  [265, "فضائل وثواب وخواص"],
  [327, "فضائل وثواب وخواص"],
  [379, "آداب وأحكام"]
]);

function stableEq(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function validateParity(datasets) {
  const { errors, assert, check, jsonEq } = createAssert();
  const { full, index, schedule, buckets } = datasets ?? loadCoreDatasets();
  const homeIndex = datasets?.homeIndex ?? readJson("data/mafatih_home_index.json");

  if (!check(!(!Array.isArray(full) || full.length === 0), "data/mafatih_full.json must be a non-empty array")) return { name: "parity", ok: false, errors, summary: "invalid mafatih_full.json" };
  if (!check(Array.isArray(index), "data/mafatih_index.json must be an array")) return { name: "parity", ok: false, errors, summary: "invalid mafatih_index.json" };

  const fullById = new Map();
  for (const item of full) {
    if (!check(Number.isInteger(item?.id), `mafatih_full.json contains item with non-integer id: ${JSON.stringify(item?.id)}`)) continue;
    assert(!(fullById.has(item.id)), `mafatih_full.json duplicate ID ${item.id}`);
    fullById.set(item.id, item);
  }

  const indexById = new Map();
  for (const item of index) {
    if (!check(Number.isInteger(item?.id), `mafatih_index.json contains item with non-integer id: ${JSON.stringify(item?.id)}`)) continue;
    assert(!(indexById.has(item.id)), `mafatih_index.json duplicate ID ${item.id}`);
    indexById.set(item.id, item);
  }

  assert(fullById.size === indexById.size, `Item count mismatch: mafatih_full.json has ${fullById.size}, mafatih_index.json has ${indexById.size}`);

  for (const id of indexById.keys()) {
    assert(fullById.has(id), `ID ${id}: present in data/mafatih_index.json but missing from data/mafatih_full.json`);
  }

  // Load all chunk files under data/details/
  const chunkFiles = listDataShardChunks("details");
  const chunkMap = new Map();
  const seenChunkIds = new Set();
  for (const rel of chunkFiles) {
    const m = rel.match(/chunk_(\d+)\.json$/);
    const num = Number(m[1]);
    const parsed = readJson(rel);
    chunkMap.set(num, parsed);
    for (const idStr of Object.keys(parsed)) {
      const id = Number(idStr);
      assert(fullById.has(id), `ID ${idStr}: present in ${rel} but missing from data/mafatih_full.json`);
      assert(Math.floor(id / DETAIL_CHUNK_STEP) === num, `ID ${idStr}: stored in ${rel} but expected in data/details/chunk_${Math.floor(id / DETAIL_CHUNK_STEP)}.json`);
      assert(!(seenChunkIds.has(id)), `ID ${idStr}: duplicated across detail chunks`);
      seenChunkIds.add(id);
    }
  }

  const PROJECTED_FIELD_SPECS = {
    requires_wudu: { expected: f => (f.requires_wudu === true ? true : undefined), strictOmit: true, msg: (id, lbl) => `ID ${id}: 'requires_wudu' in ${lbl} must be omitted when false and true when true` },
    hero_eligible: { expected: f => (f.hero_eligible === true ? true : undefined), msg: (id, lbl) => `ID ${id}: 'hero_eligible' in ${lbl} must be omitted when false and true when true` },
    schedule_anchor: { expected: f => (f.schedule_anchor === null ? undefined : f.schedule_anchor), msg: (id, lbl) => `ID ${id}: 'schedule_anchor' in ${lbl} must be omitted when null` },
    content_status: { expected: f => (f.content_status && f.content_status !== "complete" ? f.content_status : undefined), strictOmit: true, msg: (id, lbl) => `ID ${id}: 'content_status' in ${lbl} must be omitted when "complete"` },
    entry_kind: { expected: f => (f.entry_kind && f.entry_kind !== "practice" ? f.entry_kind : undefined), strictOmit: true, msg: (id, lbl) => `ID ${id}: 'entry_kind' in ${lbl} must be omitted when "practice"` },
    verification_status: { expected: f => (f.verification_status && f.verification_status !== "verified" ? f.verification_status : undefined), strictOmit: true, msg: (id, lbl) => `ID ${id}: 'verification_status' in ${lbl} must be omitted when "verified"` },
    timing_label: { expected: f => (typeof f.execution_window?.label_ar === "string" && f.execution_window.label_ar.trim() ? f.execution_window.label_ar.trim() : undefined), strictOmit: true, msg: (id, lbl) => `ID ${id}: 'timing_label' diverges between data/mafatih_full.json and ${lbl}` },
    about: { expected: (f, lbl) => (lbl === "data/mafatih_home_index.json" ? projectHomeIndexAbout(f) : f.about), strictOmit: true, msg: (id, lbl) => `ID ${id}: 'about' diverges between data/mafatih_full.json and ${lbl}` },
    tags: {
      eq: (f, p, lbl) => {
        if (lbl === "data/mafatih_home_index.json") {
          const expected = projectHomeIndexTags(f);
          return expected === undefined ? !("tags" in p) : stableEq(expected, p.tags);
        }
        return stableEq(f.tags, p.tags);
      },
      msg: (id, lbl) => `ID ${id}: 'tags' diverges between data/mafatih_full.json and ${lbl}`
    },
    execution_window: { eq: (f, p) => stableEq(compactExecutionWindow(f.execution_window), p.execution_window), msg: (id, lbl) => `ID ${id}: 'execution_window' diverges between data/mafatih_full.json and ${lbl}` }
  };
  const checkProjectedFields = (id, lbl, fullItem, projected, fields, { skipUndefined = false } = {}) => {
    for (const field of fields) {
      const spec = PROJECTED_FIELD_SPECS[field];
      if (spec) {
        if (spec.eq) {
          assert(spec.eq(fullItem, projected, lbl), spec.msg(id, lbl));
        } else {
          const expected = spec.expected(fullItem, lbl);
          assert(!(projected[field] !== expected || (spec.strictOmit && expected === undefined && field in projected)), spec.msg(id, lbl));
        }
      } else {
        assert((skipUndefined && fullItem[field] === undefined) || stableEq(fullItem[field], projected[field]), `ID ${id}: '${field}' diverges between data/mafatih_full.json and ${lbl}`);
      }
    }
  };

  let scheduledCount = 0;
  for (const item of full) {
    const id = item.id;
    const idStr = String(id);

    // 1. mafatih_index.json parity
    const idxItem = indexById.get(id);
    if (check(idxItem, `ID ${id}: missing from data/mafatih_index.json`)) {
      checkProjectedFields(id, "data/mafatih_index.json", item, idxItem, INDEX_PARITY_FIELDS);
      const rawRecurrence = typeof item.execution_window?.recurrence === "string" && item.execution_window.recurrence
        ? item.execution_window.recurrence
        : undefined;
      const expectedRecurrence = rawRecurrence && rawRecurrence !== "anytime" ? rawRecurrence : undefined;
      assert(!(idxItem.recurrence !== expectedRecurrence || (expectedRecurrence === undefined && "recurrence" in idxItem)), `ID ${id}: hoisted 'recurrence' diverges between data/mafatih_full.json (${JSON.stringify(expectedRecurrence)}) and data/mafatih_index.json (${JSON.stringify(idxItem.recurrence)})`);
      for (const omittedField of INDEX_OMITTED_FIELDS) {
        assert(!(omittedField in idxItem), `ID ${id}: omitted field '${omittedField}' must not appear in slim data/mafatih_index.json`);
      }
    }

    // 2. data/details/chunk_*.json combined chunk parity
    const chunkNum = Math.floor(id / DETAIL_CHUNK_STEP);
    const chunkRel = `data/details/chunk_${chunkNum}.json`;
    if (!chunkMap.has(chunkNum) && check(existsSync(repoPath(chunkRel)), `ID ${id}: missing chunk file ${chunkRel}`)) {
      chunkMap.set(chunkNum, readJson(chunkRel));
    }
    const detail = chunkMap.get(chunkNum)?.[idStr];
    if (check(detail, `ID ${id}: missing from ${chunkRel}`)) {
      for (const omittedField of DETAIL_CHUNK_OMITTED_FIELDS) {
        assert(!(omittedField in detail), `ID ${id}: omitted field '${omittedField}' must not appear in ${chunkRel}`);
      }
      checkProjectedFields(id, chunkRel, item, detail, DETAIL_CHUNK_FIELDS, { skipUndefined: true });
      for (const field of CHUNK_STRING_FIELDS) {
        assert((detail[field] ?? "") === (item[field] ?? ""), `ID ${id}: '${field}' diverges between data/mafatih_full.json and ${chunkRel}`);
      }
      assert(Array.isArray(detail.citations), `ID ${id}: missing compact 'citations' array in ${chunkRel}`);
      assert(("subtemporal" in detail), `ID ${id}: missing 'subtemporal' in ${chunkRel}`);
      for (const field of CHUNK_OPTIONAL_FIELDS) {
        jsonEq(detail[field], item[field], `ID ${id}: '${field}' diverges between data/mafatih_full.json and ${chunkRel}`);
      }
    }

    assert(VALID_ENTRY_KINDS.has(item.entry_kind), `ID ${id}: invalid entry_kind ${JSON.stringify(item.entry_kind)}`);
    assert(!(item.entry_kind === "reference_note" && !VALID_REFERENCE_NOTE_TYPES.has(item.type)), `ID ${id} (reference_note): invalid practice-only type ${JSON.stringify(item.type)}`);
    assert(!(EXPECTED_RECLASSIFIED_REFERENCE_TYPES.has(id) && item.type !== EXPECTED_RECLASSIFIED_REFERENCE_TYPES.get(id)), `ID ${id}: expected reclassified reference_note type ${JSON.stringify(EXPECTED_RECLASSIFIED_REFERENCE_TYPES.get(id))}, got ${JSON.stringify(item.type)}`);

    // 3. data/calendar_schedule.json parity (including is_eve / include_eve flags)
    const isNonPracticeNote = item.entry_kind === "structural_note" || item.entry_kind === "reference_note";
    const hasFullCal = item.calendar_rules !== undefined;
    const schedRules = schedule[idStr];
    if (isNonPracticeNote) {
      assert(!hasFullCal && schedRules === undefined, `ID ${id} (${item.entry_kind}): must not have calendar_rules in mafatih_full.json or calendar_schedule.json`);
    } else if (hasFullCal) {
      scheduledCount++;
      if (check(schedRules, `ID ${id}: has calendar_rules in data/mafatih_full.json but missing from data/calendar_schedule.json`)) {
        assert(stableEq(item.calendar_rules.map(r => {
          if (!r || typeof r !== "object" || r.is_eve !== false) return r;
          const { is_eve: _omit, ...rest } = r;
          return rest;
        }), schedRules), `ID ${id}: calendar_rules (including is_eve/include_eve) diverges between data/mafatih_full.json and data/calendar_schedule.json`);
      }
    } else {
      assert(schedRules === undefined, `ID ${id}: present in data/calendar_schedule.json but has no calendar_rules in data/mafatih_full.json`);
    }
  }

  for (const idStr of Object.keys(schedule)) {
    assert(fullById.has(Number(idStr)), `ID ${idStr}: present in data/calendar_schedule.json but missing from data/mafatih_full.json`);
    const rules = schedule[idStr];
    if (Array.isArray(rules)) {
      for (const r of rules) {
        assert(!(r && typeof r === "object" && "is_eve" in r && r.is_eve === false), `ID ${idStr}: calendar_schedule.json rule must omit redundant is_eve: false`);
      }
    }
  }
  if (buckets && typeof buckets === "object") {
    for (const [sec, val] of Object.entries(buckets)) {
      if (sec === "version") continue;
      if (!check(val && typeof val === "object" && Object.keys(val).length > 0, `data/calendar_schedule.json buckets.${sec} must be omitted when empty`)) continue;
      const entries = sec === "monthly_last_day" ? [[sec, val]] : Object.entries(val);
      for (const [k, b] of entries) {
        if (!check(b && typeof b === "object" && Object.keys(b).length > 0, `data/calendar_schedule.json buckets.${sec}["${k}"] must be omitted when empty`)) continue;
        assert(!(Array.isArray(b.eve_after_sunset) && b.eve_after_sunset.length === 0), `data/calendar_schedule.json buckets.${sec}["${k}"] must omit empty eve_after_sunset array`);
        assert(!(Array.isArray(b.daytime) && b.daytime.length === 0), `data/calendar_schedule.json buckets.${sec}["${k}"] must omit empty daytime array`);
      }
    }
  }

  // 5. data/mafatih_home_index.json parity & canonical_id closure
  if (check(Array.isArray(homeIndex), "data/mafatih_home_index.json must be an array")) {
    const homeById = new Map();
    for (const item of homeIndex) {
      if (!check(Number.isInteger(item?.id), `mafatih_home_index.json contains item with non-integer id: ${JSON.stringify(item?.id)}`)) continue;
      assert(!(homeById.has(item.id)), `mafatih_home_index.json duplicate ID ${item.id}`);
      homeById.set(item.id, item);
      const fullItem = fullById.get(item.id);
      if (!check(fullItem, `ID ${item.id}: present in data/mafatih_home_index.json but missing from data/mafatih_full.json`)) continue;
      for (const omitted of HOME_INDEX_OMITTED_FIELDS) {
        assert(!(omitted in item), `ID ${item.id}: omitted field '${omitted}' must not appear in data/mafatih_home_index.json`);
      }
      checkProjectedFields(item.id, "data/mafatih_home_index.json", fullItem, item, HOME_INDEX_FIELDS);
      if (check(item.schedule_mode !== "excluded", `ID ${item.id}: excluded row must not appear in data/mafatih_home_index.json`)) {
        assert(item.execution_window?.recurrence !== "anytime", `ID ${item.id}: dead anytime row must not appear in data/mafatih_home_index.json`);
      }
    }
    for (const excludedId of [20, 143, 555]) {
      assert(!(homeById.has(excludedId)), `ID ${excludedId}: excluded duplicate must be omitted from data/mafatih_home_index.json`);
    }
    const item182 = fullById.get(182);
    if (check(item182, "ID 182: missing from data/mafatih_full.json")) {
      const cls182 = classifyWorshipItem(item182);
      assert(!(cls182.mode !== "timed" || cls182.anchor !== "fajr"), `ID 182: classifyWorshipItem expected mode='timed' anchor='fajr', got mode=${JSON.stringify(cls182.mode)} anchor=${JSON.stringify(cls182.anchor)}`);
    }
    for (const item of homeIndex) {
      assert(!(item?.canonical_id !== undefined && !homeById.has(item.canonical_id)), `ID ${item.id}: canonical_id target ${item.canonical_id} missing from data/mafatih_home_index.json`);
    }
    const expectedHome = buildHomeIndex(full, buckets);
    const expectedHomeById = new Map(expectedHome.map(item => [item.id, item]));
    assert(homeById.size === expectedHomeById.size,  `data/mafatih_home_index.json row count mismatch: expected ${expectedHomeById.size}, got ${homeById.size}` );
    for (const id of expectedHomeById.keys()) {
      assert(homeById.has(id), `ID ${id}: expected in data/mafatih_home_index.json but missing`);
    }
    for (const id of homeById.keys()) {
      assert(expectedHomeById.has(id), `ID ${id}: unexpected extra row in data/mafatih_home_index.json`);
    }
  }

  // 6. Combined detail chunk exact structural parity
  const expectedDetailChunks = buildDetailChunks(full);
  assert(chunkMap.size === expectedDetailChunks.size, `Combined detail chunk count mismatch: expected ${expectedDetailChunks.size}, got ${chunkMap.size}`);
  for (const [chunkNum, expectedChunk] of expectedDetailChunks.entries()) {
    const actualChunk = chunkMap.get(chunkNum);
    if (!actualChunk) {
      errors.push(`Missing combined detail chunk data/details/chunk_${chunkNum}.json`);
      continue;
    }
    jsonEq(actualChunk, expectedChunk, `Combined detail chunk data/details/chunk_${chunkNum}.json diverges from buildDetailChunks(full)`);
  }

  return validatorResult(
    "parity",
    errors,
    `${full.length} records verified across index, home_index (${Array.isArray(homeIndex) ? homeIndex.length : 0} rows), ${chunkMap.size} combined chunks, and ${scheduledCount} scheduled rules`
  );
}

const MIN_OVERLAP_TOKENS = 15;
const TOKEN_CONTAINMENT_THRESHOLD = 0.95;
const TRIGRAM_CONTAINMENT_THRESHOLD = 0.85;
const COMPOSITE_CHILD_CONTAINMENT_THRESHOLD = 0.90;
const COMPOSITE_MIN_CHILDREN = 3;

// Explicitly reviewed multi-part anthologies that intentionally contain standalone child practices
const REVIEWED_ANTHOLOGY_IDS = new Set([77, 505]);

// Explicitly reviewed distinct practice pairs that share an embedded formula or opening
// without being canonical duplicates (keyed as "<minId>-<maxId>").
const REVIEWED_OVERLAP_EXCEPTIONS = new Map([
  ["432-475", "Distinct practices: 432 is a daily post-Fajr dua (requires_wudu=false), 475 is a two-rak'ah prayer (requires_wudu=true)"],
  ["420-466", "Distinct Tahlil practices sharing only a 16-word opening formula"],
  ["554-589", "Distinct contexts: 554 is a daily morning/evening dua, 589 is an anytime protection dua"],
  ["153-154", "Separate 1st-of-Ramadan entries with distinct supplementary acts"],
  ["132-133", "Separate Ramadan post-prayer duas sharing opening supplication"],
  ["366-676", "Short pre-study dua (676) embedded inside longer comprehension supplication (366)"],
  ["378-695", "Short occultation dua (695) embedded inside longer occultation supplication (378)"],
  ["444-540", "Short eye-pain dua (540) embedded inside comprehensive bedtime adab (444)"],
  ["189-385", "Short Arafah dua (385) embedded inside Imam al-Sadiq Arafah salawat (189)"],
  ["9-447", "Short morning/evening dhikr (447) embedded inside longer Sajdat al-Shukr collection (9)"],
  ["188-447", "Short morning/evening dhikr (447) embedded inside Prophet tasbihat collection (188)"],
  ["404-447", "Short morning/evening dhikr (447) embedded inside dawn supplication (404)"],
  ["299-326", "Standalone salawat on Imam al-Mahdi (326) excerpted from Ziyarah Al Yasin (299)"],
  ["137-138", "Standalone Ramadan night prayer (138) embedded inside Ramadan night deeds (137)"],
  ["159-671", "Shared Qur'an-tawassul supplication between Surah al-Mulk (671) and Laylat al-Qadr (159)"],
  ["8-432", "Short distress dua (432) embedded inside Fajr ta'qibat (8)"],
  ["3-432", "Short distress dua (432) embedded inside shared ta'qibat (3)"],
  ["52-432", "Short distress dua (432) embedded inside Dua al-Asharat (52)"],
  ["149-153", "Short 1st-Ramadan dua (153) embedded inside 1st-Ramadan eve/day deeds (149)"],
  ["232-312", "Distinct Mafatih entries for Ziyarat Amin Allah: Imam Ali in Najaf (232) vs universal Ziyarat Amin Allah for any Imam (312)"],
  ["295-329", "Distinct Mafatih ziyarahs sharing the Prophets & Imams salutation formula: Lady Hakima (295) vs Lady Fatimah al-Ma'sumah (329)"],
  ["566-568", "Distinct Imam al-Sadiq house-departure duas sharing the closing refuge formula (بسم الله توكلت على الله vs بسم الله آمنت بالله)"],
  ["114-321", "Standalone salawat on Imam al-Kazim (321) embedded inside 25th Rajab martyrdom deeds (114)"],
  ["205-316", "Standalone salawat on Lady Fatimah al-Zahra (316) embedded inside 20th Jumada al-Akhirah birth deeds (205)"],
  ["308-374", "Distinct Mafatih narrations of Ziyarah al-Jami'ah al-Saghirah: Bab 3 (308) vs Mulhaqat 1 extended version with closing testimony (374)"],
  ["328-383", "Distinct canonical Imamzadeh Ziyarahs: Khatima 1 Ziyarah of the Children of the Imams (328) vs Mulhaqat 2 Ziyarah opening with salutation to the Prophet (383)"],
  ["67-526", "Distinct Mafatih entries for Hirz al-Nur: Bab 1 general Hirz of Lady Fatimah (67) vs al-Baqiyat al-Salihat fever ta'widh #2 (526)"],
  ["426-549", "Standalone morning protection dua (549) embedded inside longer Fajr ta'qibat collection (426)"],
  ["513-514", "Standalone toothache Quranic verse 27:88 (514) embedded inside longer mouth-and-tooth pain dua (513)"],
  ["8-430", "Standalone post-Fajr comprehensive dua (430) embedded inside Fajr ta'qibat collection (8)"],
  ["426-430", "Standalone post-Fajr comprehensive dua (430) embedded inside Fajr ta'qibat collection (426)"],
  ["136-303", "Standalone salawat on Imam al-Mahdi (303) excerpted from Dua al-Iftitah (136)"],
  ["277-291", "Distinct Mafatih ziyarahs sharing the canonical dual-Imam salutation formula: Kadhimayn (277) vs Askariyyayn (291)"]
]);

function buildFeatureRecord(item) {
  const norm = normalizeArabicText(item.arabic_text);
  const tokens = norm ? norm.split(" ") : [];
  const tokenSet = new Set(tokens);
  const trigrams = new Set();
  for (let i = 0; i <= tokens.length - 3; i++) {
    trigrams.add(`${tokens[i]} ${tokens[i + 1]} ${tokens[i + 2]}`);
  }
  return { id: item.id, title: item.title, norm, tokens, tokenSet, trigrams };
}

function setContainment(smallerSet, largerSet) {
  if (smallerSet.size === 0) return 0;
  let hits = 0;
  for (const elem of smallerSet) {
    if (largerSet.has(elem)) hits++;
  }
  return hits / smallerSet.size;
}

function validateDuplicates(datasets) {
  const { errors, assert } = createAssert();
  const { full } = datasets ?? loadCoreDatasets();
  const byId = new Map(full.map(item => [item.id, item]));

  // 1. Regression locks for curated Wave 8/10/15/16 & Round 56 canonical duplicate links
  const expectedCanonicalLinks = [
    [139, 176],
    [278, 220],
    [300, 49],
    [521, 520],
    [555, 447],
    [565, 642],
    [609, 71],
    [667, 422],
    [677, 661]
  ];
  for (const [dupId, canonId] of expectedCanonicalLinks) {
    const item = byId.get(dupId);
    assert(Boolean(item) && item.canonical_id === canonId && item.schedule_mode === "excluded", `ID ${dupId}: expected canonical_id=${canonId} with schedule_mode='excluded' (got canonical_id=${JSON.stringify(item?.canonical_id)}, schedule_mode=${JSON.stringify(item?.schedule_mode)})`);
  }
  const item77 = byId.get(77);
  assert(Boolean(item77) && item77.canonical_id === undefined && item77.schedule_mode !== "excluded", `ID 77 (المناجاة الخمس عشرة): must remain a standalone anthology without canonical_id or schedule_mode='excluded' (got canonical_id=${JSON.stringify(item77?.canonical_id)}, schedule_mode=${JSON.stringify(item77?.schedule_mode)})`);
  // Reject any lossy canonical_id redirect where source text is more than 2x the target text
  for (const item of full) {
    if (item.canonical_id === undefined) continue;
    const target = byId.get(item.canonical_id);
    if (!target) continue;
    const srcLen = typeof item.arabic_text === "string" ? item.arabic_text.length : 0;
    const tgtLen = typeof target.arabic_text === "string" ? target.arabic_text.length : 0;
    assert(!(tgtLen > 0 && srcLen > 2 * tgtLen),  `Lossy canonical_id link on ID ${item.id} -> ${item.canonical_id}: source arabic_text.length (${srcLen}) > 2 * target.arabic_text.length (${tgtLen})` );
  }
  const item432 = byId.get(432);
  const item475 = byId.get(475);
  assert(Boolean(item432) && item432.canonical_id === undefined && item432.schedule_mode !== "excluded" && Boolean(item475) && item475.canonical_id === undefined && item475.schedule_mode !== "excluded", "IDs 432 and 475 must remain distinct unlinked practices");
  // Wave 15: ID 502 (Salat for Forgiveness of Sins) must NOT link to unrelated ID 492 (Salat al-Hajah with Hawqalah)
  const item492 = byId.get(492);
  const item502 = byId.get(502);
  assert(Boolean(item492) && item492.canonical_id === undefined && item492.schedule_mode !== "excluded" && Boolean(item502) && item502.canonical_id === undefined && item502.schedule_mode !== "excluded", `IDs 492 and 502 must remain distinct unlinked practices (got 502 canonical_id=${JSON.stringify(item502?.canonical_id)}, schedule_mode=${JSON.stringify(item502?.schedule_mode)})`);
  // Wave 15: Distinct canonical pairs (308/374, 328/383), canonical #176, and Wave 16 distinct fever ta'widh narrations (525/527) must remain active unlinked practices
  for (const distinctId of [308, 374, 176, 328, 383, 525, 527]) {
    const dItem = byId.get(distinctId);
    assert(Boolean(dItem) && dItem.canonical_id === undefined && dItem.schedule_mode !== "excluded", `ID ${distinctId}: must remain a distinct active practice without canonical_id or schedule_mode='excluded'`);
  }

  // 2. Pairwise overlap & composite container detection across active unlinked practices
  const activePractices = full
    .filter(item =>
      item.entry_kind === "practice" &&
      item.canonical_id === undefined &&
      item.schedule_mode !== "excluded"
    )
    .map(buildFeatureRecord);

  const containedChildrenByParent = new Map();
  let reviewedExceptionsUsed = 0;

  for (let i = 0; i < activePractices.length; i++) {
    for (let j = i + 1; j < activePractices.length; j++) {
      const a = activePractices[i];
      const b = activePractices[j];
      const [shorter, longer] = a.norm.length <= b.norm.length ? [a, b] : [b, a];
      if (shorter.tokens.length < MIN_OVERLAP_TOKENS) continue;

      const isExactSubstr = longer.norm.includes(shorter.norm);
      const tokCont = setContainment(shorter.tokenSet, longer.tokenSet);
      const triCont = setContainment(shorter.trigrams, longer.trigrams);

      const pairKey = `${Math.min(a.id, b.id)}-${Math.max(a.id, b.id)}`;
      const isReviewedException =
        REVIEWED_OVERLAP_EXCEPTIONS.has(pairKey) ||
        REVIEWED_ANTHOLOGY_IDS.has(longer.id);

      if (isExactSubstr || (tokCont >= TOKEN_CONTAINMENT_THRESHOLD && triCont >= TRIGRAM_CONTAINMENT_THRESHOLD)) {
        if (isReviewedException) {
          reviewedExceptionsUsed++;
        } else {
          errors.push(
            `Unlinked duplicate/overlap pair (${shorter.id} vs ${longer.id}): ` +
            `substr=${isExactSubstr}, tok=${tokCont.toFixed(3)}, tri=${triCont.toFixed(3)} ` +
            `("${shorter.title}" vs "${longer.title}")`
          );
        }
      }

      if (
        !isReviewedException &&
        longer.norm.length >= shorter.norm.length * 2 &&
        (isExactSubstr || (tokCont >= COMPOSITE_CHILD_CONTAINMENT_THRESHOLD && triCont >= COMPOSITE_CHILD_CONTAINMENT_THRESHOLD))
      ) {
        if (!containedChildrenByParent.has(longer.id)) {
          containedChildrenByParent.set(longer.id, []);
        }
        containedChildrenByParent.get(longer.id).push(shorter.id);
      }
    }
  }

  for (const [parentId, children] of containedChildrenByParent.entries()) {
    if (children.length >= COMPOSITE_MIN_CHILDREN) {
      const parent = byId.get(parentId);
      errors.push(
        `Unlinked composite container ID ${parentId} ("${parent?.title}") covers >= 90% of ${children.length} child practices: [${children.join(", ")}]`
      );
    }
  }

  return validatorResult(
    "duplicates",
    errors,
    `${activePractices.length} active practices checked (0 unlinked duplicate pairs, 0 unlinked composite containers, ${reviewedExceptionsUsed} reviewed exceptions)`
  );
}

// Canonical non-runtime source/schema files intentionally kept under data/
// and excluded from Cloudflare Static Assets deployment via .assetsignore.
const ALLOWLISTED_SOURCE_DATA_FILES = new Set([
  "data/mafatih_full.json"
]);

function validateOrphans() {
  const { errors, assert } = createAssert();

  // 1. Collect all static runtime references to data/* across assets/js/*.js, sw.js, and HTML pages
  const referenced = new Set();
  const scanFiles = [
    ...HTML_PAGES,
    "sw.js",
    ...walkFiles("assets/js").filter(rel => /^assets\/js\/(?:[^/]+|pages\/[^/]+)\.js$/.test(rel))
  ];

  const dataRefRe = /["'`](?:\.?\/)?(data\/[A-Za-z0-9_./-]+\.json)["'`]/g;
  const fileTexts = new Map();
  for (const rel of scanFiles) {
    const text = readText(rel);
    fileTexts.set(rel, text);
    for (const m of text.matchAll(dataRefRe)) {
      referenced.add(m[1]);
    }
  }

  const catalogSyncText = fileTexts.get("assets/js/catalog-sync.js") || "";
  const coreAppText = fileTexts.get("assets/js/core-app.js") || "";
  const runtimeLoadsDetailChunks = /data\/details\/chunk_\$\{/.test(catalogSyncText) || /data\/details\/chunk_\$\{/.test(coreAppText);

  // Read .assetsignore to ensure allowlisted non-runtime source files are excluded from edge deployment
  const ignoreSet = loadAssetsIgnore().lines;
  for (const allowed of ALLOWLISTED_SOURCE_DATA_FILES) {
    assert(ignoreSet.has(allowed), `.assetsignore must exclude allowlisted source file: ${allowed}`);
  }

  // 2. Walk every file under data/ and flag any unreferenced non-allowlisted file
  const allDataFiles = walkFiles("data");
  let chunkCount = 0;
  for (const rel of allDataFiles) {
    if (/^data\/details\/chunk_\d+\.json$/.test(rel)) {
      chunkCount++;
      assert(runtimeLoadsDetailChunks, `Orphaned detail chunk not loaded by assets/js/catalog-sync.js: ${rel}`);
      continue;
    }
    if (ALLOWLISTED_SOURCE_DATA_FILES.has(rel)) {
      continue;
    }
    assert(referenced.has(rel), `Orphaned file under data/ with zero runtime references: ${rel}`);
  }

  return validatorResult(
    "orphans",
    errors,
    `${allDataFiles.length} data/ files checked (${chunkCount} combined detail chunks, ${ALLOWLISTED_SOURCE_DATA_FILES.size} allowlisted source file, 0 orphans)`
  );
}

export function validateCatalogIntegrity(datasets) {
  const ds = datasets ?? loadCoreDatasets();
  const parts = [
    validateManifest(ds),
    validateParity(ds),
    validateDuplicates(ds),
    validateOrphans()
  ];
  const errors = parts.flatMap(p => p.errors || []);
  return validatorResult("catalog-integrity", errors, parts.map(p => `${p.name}: ${p.summary}`).join(" | "));
}


// === Citations & Source Provenance Validator (merged from check-citations.mjs) ===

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
const MIN_PRIMARY_SOURCE_PRACTICE_ENTRIES = 562;

// Book-context patterns for all 24 non-compiler classical sources in data/sources_catalog.json
// Shared base table with per-mode overrides for the 7 sources where prose vs note regexes differ.
const CLASSICAL_BOOK_PATTERNS = [
  { id: "al_kafi", prose: /(?:الكليني\s+في\s+الكافي|في\s+كتاب\s+الكافي|في\s+الكافي(?=$|[\s«»"()،.:؛])|عن\s+الكافي(?=$|[\s«»"()،.:؛]))/, note: /الكافي/ },
  { id: "misbah_al_mutahajjid", re: /مصباح\s+المتهجد/ },
  { id: "iqbal_al_amal", prose: /اقبال\s+الاعمال|في\s+الاقبال(?=$|[\s«»"()،.:؛])/, note: /اقبال\s+الاعمال|الاقبال/ },
  { id: "man_la_yahduruhu_al_faqih", prose: /من\s+لا\s+يحضره\s+الفقيه/, note: /من\s+لا\s+يحضره\s+الفقيه|الفقيه/ },
  { id: "al_balad_al_amin", re: /البلد\s+الامين/ },
  { id: "kamil_al_ziyarat", re: /كامل\s+الزيارات/ },
  { id: "tahdhib_al_ahkam", prose: /تهذيب\s+الاحكام|في\s+التهذيب(?=$|[\s«»"()،.:؛])/, note: /تهذيب\s+الاحكام|التهذيب/ },
  { id: "al_misbah_kafami", prose: /مصباح\s+الكفعمي|جنه\s+الامان|الكفعمي\s+في\s+المصباح/, note: /مصباح\s+الكفعمي|جنه\s+الامان|الكفعمي[\s\S]{0,40}المصباح|البلد\s+الامين\s+والمصباح|في\s+المصباح(?=$|[\s«»"()،.:؛])/ },
  { id: "al_sahifa_al_sajjadiyya", re: /الصحيفه\s+السجاديه/ },
  { id: "jamal_al_usbu", re: /جمال\s+الاسبوع/ },
  { id: "muhaj_al_daawat", re: /مهج\s+الدعوات/ },
  { id: "uyun_akhbar_al_rida", re: /عيون\s+اخبار\s+الرضا/ },
  { id: "al_mazar_al_kabir", re: /المزار\s+الكبير/ },
  { id: "misbah_al_zair", re: /مصباح\s+الزائر/ },
  { id: "makarim_al_akhlaq", prose: /(?:في\s+|كتاب\s+|الطبرسي\s+في\s+)مكارم\s+الاخلاق/, note: /مكارم\s+الاخلاق/ },
  { id: "thawab_al_amal", re: /ثواب\s+الاعمال/ },
  { id: "tibb_al_aimma", re: /طب\s+الائمه/ },
  { id: "al_aman_min_akhtar_al_asfar", re: /الامان\s+من\s+اخطار/ },
  { id: "bihar_al_anwar", prose: /(?:بحار\s+الانوار|(?:المجلسي|روي|اورده|نقل|في\s+كتاب)\s+في\s+البحار(?=$|[\s«»"()،.:؛]))/, note: /بحار\s+الانوار|البحار/ },
  { id: "zad_al_maad", re: /زاد\s+المعاد/ },
  { id: "tuhfat_al_zair", re: /تحفه\s+الزائر/ },
  { id: "wasail_al_shia", re: /وسائل\s+الشيعه/ },
  { id: "al_sahifa_al_alawiyya", re: /الصحيفه\s+العلويه/ },
  { id: "awalim_al_ulum", re: /عوالم\s+العلوم/ }
];
const PROSE_BOOK_PATTERNS = CLASSICAL_BOOK_PATTERNS.map(p => ({ id: p.id, re: p.prose || p.re }));
const NOTE_BOOK_PATTERNS = CLASSICAL_BOOK_PATTERNS.map(p => ({ id: p.id, re: p.note || p.re }));

// Unambiguous author-level prose attributions where any of the author's cataloged books satisfies the link
const PROSE_AUTHOR_PATTERNS = [
  { label: "المجلسي", re: /(?:روي|اورده|نقل|تبعه)\s+(?:العلامه\s+)?المجلسي/, acceptedIds: ["bihar_al_anwar", "zad_al_maad", "tuhfat_al_zair"] },
  { label: "ابن طاووس", re: /(?:قال|رواه|اورده|نقل)\s+(?:السيد\s+)?ابن\s+طاووس/, acceptedIds: ["iqbal_al_amal", "jamal_al_usbu", "muhaj_al_daawat", "misbah_al_zair", "al_aman_min_akhtar_al_asfar"] },
  { label: "الكفعمي", re: /(?:قال|رواه|اورده)\s+(?:الشيخ\s+)?الكفعمي/, acceptedIds: ["al_balad_al_amin", "al_misbah_kafami"] }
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
  const { errors, assert, check, jsonEq } = createAssert();
  const { full, sources, citations } = datasets ?? loadCoreDatasets();

  if (!check(!(!Array.isArray(sources) || sources.length === 0), "data/sources_catalog.json must be a non-empty array")) return { name: "citations", ok: false, errors, summary: "invalid sources_catalog.json" };
  if (!check(!(!citations || typeof citations !== "object" || Array.isArray(citations)), "Embedded citations in data/details/chunk_*.json must form a JSON object")) return { name: "citations", ok: false, errors, summary: "invalid embedded citations" };

  const sourceById = new Map();
  for (let i = 0; i < sources.length; i++) {
    const src = sources[i];
    if (!check(!(!src || typeof src !== "object"), `sources_catalog.json[${i}]: entry must be an object`)) continue;
    for (const field of ["source_id", "book_title", "author", "edition"]) {
      assert(!(typeof src[field] !== "string" || !src[field].trim()), `sources_catalog.json[${i}] (${src.source_id ?? "unknown"}): missing or empty '${field}'`);
    }
    assert(VALID_SOURCE_TIERS.has(src.source_tier), `sources_catalog.json[${i}] (${src.source_id ?? "unknown"}): invalid or missing 'source_tier' ${JSON.stringify(src.source_tier)}`);
    assert(!(sourceById.has(src.source_id)), `sources_catalog.json duplicate source_id: ${src.source_id}`);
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
    assert(VALID_ENTRY_KINDS.has(item.entry_kind), `ID ${idStr}: invalid entry_kind ${JSON.stringify(item.entry_kind)}`);
    const chunkPath = `data/details/chunk_${Math.floor(item.id / DETAIL_CHUNK_STEP)}.json`;
    const entry = citations[idStr];
    if (!check(!(!entry || typeof entry !== "object"), `ID ${idStr}: missing from ${chunkPath}`)) continue;

    assert(VALID_VERIFICATION_STATUSES.has(item.verification_status), `ID ${idStr}: invalid verification_status in mafatih_full.json: ${JSON.stringify(item.verification_status)}`);
    assert(VALID_VERIFICATION_STATUSES.has(entry.verification_status), `ID ${idStr}: invalid verification_status in ${chunkPath}: ${JSON.stringify(entry.verification_status)}`);
    assert(entry.verification_status === item.verification_status, `ID ${idStr}: verification_status diverges (${item.verification_status} vs ${entry.verification_status})`);

    const fullCits = Array.isArray(item.citations) ? item.citations : [];
    const byIdCits = Array.isArray(entry.citations) ? entry.citations : null;
    if (!check(byIdCits, `ID ${idStr}: ${chunkPath} entry missing citations array`)) continue;
    if (!check(fullCits.length === byIdCits.length, `ID ${idStr}: citations count diverges (${fullCits.length} in mafatih_full.json vs ${byIdCits.length} in ${chunkPath})`)) continue;

    const isStructuralIntro = item.entry_kind === "structural_note";
    const expectedTier = getVerificationTier(
      entry.verification_status,
      byIdCits,
      isStructuralIntro,
      sourceById
    );
    assert(VALID_VERIFY_TIERS.has(item.verification_tier), `ID ${idStr}: invalid verification_tier ${JSON.stringify(item.verification_tier)}`);
    assert(item.verification_tier === expectedTier, `ID ${idStr}: verification_tier diverges (stored ${JSON.stringify(item.verification_tier)} vs expected ${JSON.stringify(expectedTier)})`);

    const isDaily = item.temporal === DAILY_TEMPORAL;
    const hasTitleAttribution = hasDirectProphetOrImamTitleAttribution(item.title);
    const hasFadilaAttribution = hasDirectProphetOrImamFadilaAttribution(item.fadila);
    const fullArabicNorm = normalizeArabicCore((item.arabic_text || "").trim());
    const hasOpeningArabicAttribution = item.entry_kind === "practice" && OPENING_ARABIC_EXPLICIT_NARRATOR_RE.test(fullArabicNorm);

    // Devotional-opening guard: verbatim prayer/tasbih/ziyarah openings cannot be reference_note or biographical/geographical mafatih_only notes
    if (DEVOTIONAL_OPENING_FORMULA_RE.test(fullArabicNorm)) {
      assert(!(item.entry_kind === "reference_note" && !/وقد\s+وردت\s+الروايات/.test(fullArabicNorm)), `ID ${idStr}: verbatim devotional opening must not be classified as entry_kind='reference_note'`);
      for (let ci = 0; ci < byIdCits.length; ci++) {
        const cNoteNorm = normalizeArabicCore(byIdCits[ci]?.note || "");
        assert(!(byIdCits[ci]?.source_id === "mafatih_al_jinan" && BIOGRAPHICAL_OR_GEO_NOTE_RE.test(cNoteNorm)), `ID ${idStr} citation[${ci}]: verbatim devotional opening contradicts biographical/geographical mafatih_only note`);
      }
    }
    if (item.entry_kind === "practice") {
      if (item.verification_tier === "umbrella_linked") umbrellaLinkedPracticeCount++;
      if (item.verification_tier === "secondary_linked") secondaryLinkedPracticeCount++;
    }

    assert(!(isDaily && byIdCits.length === 0), `ID ${idStr}: daily practice must not have an empty citations array`);
    assert(!(EDITORIAL_INTRO_IDS.has(item.id) && byIdCits.length === 0), `ID ${idStr}: editorial introduction must include explicit provenance citation`);
    if (PHASE_A_CORE_DAILY_IDS.has(item.id)) {
      assert(item.verification_status === "verified", `ID ${idStr}: core daily practice must have verification_status 'verified'`);
      const expectedCoreTier = PHASE_A_EXPECTED_TIERS.get(item.id) ?? "page_verified";
      assert(item.verification_tier === expectedCoreTier, `ID ${idStr}: core daily practice must have verification_tier '${expectedCoreTier}' (got ${JSON.stringify(item.verification_tier)})`);
      // ID 305 (Fajr ziyarah for Imam al-Mahdi) is a compiled ziyarah from Misbah al-Za'ir / Bihar vol. 99 p. 114
      // with compiler provenance rather than a fabricated Imam attribution.
      const hasVerifiedNumericAndSpecific = byIdCits.some(
        c =>
          (c.narrator_specificity === "specific" || (item.id === 305 && c.narrator_specificity === "compiler")) &&
          Number.isInteger(c.page) &&
          c.page >= 1
      );
      assert(hasVerifiedNumericAndSpecific, `ID ${idStr}: core daily practice must have at least one specific-narrator citation with numeric page`);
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
    assert(!(!hasPrimarySource && hasSecondarySource && SECONDARY_PRIMARY_CLAIM_RE.test(noteNorm)), `ID ${idStr}: secondary-only entry claims primary hadith sources in citations[].note`);

    for (let i = 0; i < byIdCits.length; i++) {
      totalCitations++;
      const cc = byIdCits[i];
      const fc = fullCits[i];
      const src = sourceById.get(cc?.source_id);
      if (!check(src, `ID ${idStr} citation[${i}]: unknown source_id ${JSON.stringify(cc?.source_id)}`)) continue;
      assert(src.book_title === fc.primary_book, `ID ${idStr} citation[${i}]: book_title mismatch (${src.book_title} vs ${fc.primary_book})`);
      assert(src.author === fc.author, `ID ${idStr} citation[${i}]: author mismatch (${src.author} vs ${fc.author})`);
      assert(cc.source_id === fc.source_id, `ID ${idStr} citation[${i}]: source_id mismatch (${cc.source_id} vs ${fc.source_id})`);
      assert(src.edition === fc.edition, `ID ${idStr} citation[${i}]: edition mismatch (${src.edition} vs ${fc.edition})`);
      assert(src.source_tier === fc.source_tier, `ID ${idStr} citation[${i}]: source_tier mismatch (${src.source_tier} vs ${fc.source_tier})`);

      // Structured citation schema validation
      assert(!(typeof cc.narrator !== "string" || !cc.narrator.trim()), `ID ${idStr} citation[${i}]: missing or empty 'narrator'`);
      assert(!(typeof cc.section !== "string" || !cc.section.trim()), `ID ${idStr} citation[${i}]: missing or empty 'section'`);
      assert(VALID_NARRATOR_SPECIFICITIES.has(cc.narrator_specificity), `ID ${idStr} citation[${i}]: invalid 'narrator_specificity' ${JSON.stringify(cc.narrator_specificity)}`);
      assert(!(cc.volume !== undefined && (!Number.isInteger(cc.volume) || cc.volume < 1)), `ID ${idStr} citation[${i}]: 'volume' must be a positive integer when present`);
      assert(!(cc.page !== undefined && (!Number.isInteger(cc.page) || cc.page < 1)), `ID ${idStr} citation[${i}]: 'page' must be a positive integer when present`);

      assert(!(cc.narrator_specificity === "specific" && typeof cc.narrator === "string" && UNNAMED_MANUSCRIPT_NARRATOR_RE.test(cc.narrator)), `ID ${idStr} citation[${i}]: unnamed-manuscript narrator must not use narrator_specificity='specific' (${cc.narrator})`);

      if (cc.narrator_specificity === "generic_umbrella") {
        genericUmbrellaCount++;
        assert(!(isDaily), `ID ${idStr} citation[${i}]: daily practice must not use 'generic_umbrella' narrator (${item.title})`);
        assert(!(hasTitleAttribution), `ID ${idStr} citation[${i}]: direct Prophet/Imam title attribution must not use 'generic_umbrella' narrator (${item.title})`);
        assert(!(hasFadilaAttribution), `ID ${idStr} citation[${i}]: direct Prophet/Imam fadila attribution must not use 'generic_umbrella' narrator (${item.title})`);
        assert(!(hasOpeningArabicAttribution), `ID ${idStr} citation[${i}]: explicit opening arabic_text attribution must not use 'generic_umbrella' narrator (${item.title})`);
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
      assert(!(item.book === "الملحقات 2: الباقيات الصالحات" && typeof cc.note === "string" && BAQIYAT_BOILERPLATE_MAFATIH_NOTE_RE.test(cc.note)),  `ID ${idStr} citation[${i}]: Baqiyat al-Salihat entry must not use boilerplate "كما أشار إليه التوثيق المرجعي في مفاتيح الجنان" in note` );

      // Cross-check opening arabic_text Imam Musa al-Kadhim attribution against citation narrator
      assert(!(typeof item.arabic_text === "string" && OPENING_MUSA_AL_KADHIM_RE.test(normalizeArabicCore(item.arabic_text.trim().slice(0, 120))) && typeof cc.narrator === "string" && cc.narrator.includes("جعفر الصادق") && !cc.narrator.includes("موسى") && !cc.narrator.includes("الكاظم")),  `ID ${idStr} citation[${i}]: opening arabic_text attributes narration to Imam Musa al-Kadhim (AS) but citation narrator says ${JSON.stringify(cc.narrator)}` );

      // Generalized book-division check (blocks non-existent divisions on al-Faqih, al-Kafi, Tahdhib, Bihar)
      const forbiddenDivs = SOURCE_FORBIDDEN_DIVISION_RULES.get(cc.source_id);
      if (forbiddenDivs) {
        for (const divRule of forbiddenDivs) {
          assert(!(divRule.re.test(cc.section || "") || divRule.re.test(fc.volume_page || "")), `ID ${idStr} citation[${i}]: ${cc.source_id} uses non-existent division matching ${divRule.re} (expected ${divRule.expected})`);
        }
      }

      // Bihar al-Anwar numeric volume-to-division range guard (e.g. vol. 84 belongs to كتاب الصلاة, not كتاب الدعاء)
      if (cc.source_id === "bihar_al_anwar" && Number.isInteger(cc.volume)) {
        const volRule = BIHAR_VOLUME_DIVISION_RULES.find(r => cc.volume >= r.minVol && cc.volume <= r.maxVol);
        if (volRule) {
          const sec = cc.section || "";
          const vp = fc.volume_page || "";
          assert(!(!volRule.expectedRe.test(sec) || !volRule.expectedRe.test(vp)),  `ID ${idStr} citation[${i}]: bihar_al_anwar vol. ${cc.volume} must reference ${volRule.expectedLabel} (got section=${JSON.stringify(sec)})` );
        }
      }

      // Note-vs-section consistency guard: explicit book division in citations[0].note must match sibling citation sections
      if (i > 0 && byIdCits[0] && typeof byIdCits[0].note === "string") {
        for (const probe of NOTE_EXPLICIT_DIVISION_PROBES) {
          if (cc.source_id === probe.sourceId && probe.noteRe.test(byIdCits[0].note)) {
            assert(!(!probe.expectedSectionRe.test(cc.section || "") || !probe.expectedSectionRe.test(fc.volume_page || "")),  `ID ${idStr} citation[${i}]: ${cc.source_id} section contradicts citations[0].note (${probe.label})` );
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
          if (narratorImam) assert(narratorImam.deathYear >= subjectImam.birthYear, `ID ${idStr} citation[${i}]: Imam-to-Imam chronological anachronism — ${narratorImam.label} (d. ${narratorImam.deathYear} AH) cannot narrate a ziyarah/salawat for ${subjectImam.label} (b. ${subjectImam.birthYear} AH)`);
        }
      }

      // Generalized chronological isnad check: late classical transmitter directly narrating ('عن') from early Infallible without 'بإسناده'
      if (typeof cc.narrator === "string" && cc.narrator.includes(" عن ") && !cc.narrator.includes("بإسناده")) {
        const [lhsRaw, rhsRaw] = cc.narrator.split(/\s+عن\s+/, 2);
        const lhsNorm = normalizeArabicCore(lhsRaw || "");
        const rhsNorm = normalizeArabicCore(rhsRaw || "");
        const tx = CLASSICAL_TRANSMITTER_DEATH_YEARS.find(t => t.re.test(lhsNorm));
        const im = INFALLIBLE_DEATH_YEARS.find(m => m.re.test(rhsNorm));
        if (tx && im) assert(tx.deathYear - im.deathYear <= CHRONOLOGICAL_ISNAD_GAP_YEARS, `ID ${idStr} citation[${i}]: chronological anachronism — ${tx.label} (d. ${tx.deathYear} AH) directly narrating from ${im.label} (d. ${im.deathYear} AH) requires 'بإسناده'`);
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
          if (matchedProbes.length === 1) assert(matchedProbes[0].expectRe.test(narrNorm), `ID ${idStr} citation[${i}]: text explicitly attributes narration to ${matchedProbes[0].label} but citation narrator says ${JSON.stringify(cc.narrator)}`);
        }
      }

      assert(!("volume_page" in cc), `ID ${idStr} citation[${i}]: redundant 'volume_page' must be omitted from ${chunkPath}`);
      for (const field of ["narrator", "narrator_specificity", "section", "note"]) {
        assert((cc[field] ?? "") === (fc[field] ?? ""), `ID ${idStr} citation[${i}]: '${field}' diverges between ${chunkPath} and mafatih_full.json`);
      }
      for (const numField of ["volume", "page"]) {
        assert(cc[numField] === fc[numField], `ID ${idStr} citation[${i}]: '${numField}' diverges between ${chunkPath} and mafatih_full.json`);
      }
    }
  }

  for (const idStr of Object.keys(citations)) {
    assert(fullById.has(idStr), `ID ${idStr}: present in sharded citation chunks but missing from data/mafatih_full.json`);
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
      jsonEq(actualCompact, expectedCompact, `ID ${idStr}: embedded citation record in data/details/chunk_${chunkNum}.json diverges from data/mafatih_full.json`);
    }
  }

  // Targeted regression locks for ID 427 (Imam Musa al-Kadhim AS)
  // and Ziyarat Amin Allah (IDs 232 & 312: Jabir ibn Yazid al-Ju'fi, not Jabir al-Ansari)
  // (Chronological بإسناده checks for IDs 53, 121, 304 are now enforced generally via CLASSICAL_TRANSMITTER_DEATH_YEARS above)
  const item427 = fullById.get("427");
  assert(!(!item427 || !item427.citations?.[0]?.narrator?.includes("موسى الكاظم")), `ID 427: citations[0].narrator must attribute narration to Imam Musa al-Kadhim (AS)`);
  for (const aminId of ["232", "312"]) {
    const aminItem = fullById.get(aminId);
    const aminCits = Array.isArray(aminItem?.citations) ? aminItem.citations : [];
    for (let i = 0; i < aminCits.length; i++) {
      const narr = aminCits[i]?.narrator || "";
      assert(!(narr.includes("الأنصاري") || !narr.includes("جابر بن يزيد الجعفي")), `ID ${aminId} citation[${i}] (Ziyarat Amin Allah): must attribute narration to Jabir ibn Yazid al-Ju'fi, not Jabir al-Ansari (got ${JSON.stringify(narr)})`);
    }
  }

  assert(!(genericUmbrellaCount > MAX_GENERIC_UMBRELLA_CITATIONS),  `Ratchet failed: generic_umbrella citation count is ${genericUmbrellaCount}, exceeding max allowed ${MAX_GENERIC_UMBRELLA_CITATIONS}` );
  assert(!(numericPageCount < MIN_NUMERIC_PAGE_CITATIONS),  `Ratchet failed: numeric page (>= 1) citation count is ${numericPageCount}, below min required ${MIN_NUMERIC_PAGE_CITATIONS}` );
  assert(!(proseOmittedPrimaryCount > MAX_PROSE_OMITTED_PRIMARY_ENTRIES),  `Ratchet failed: prose-omitted primary source entry count is ${proseOmittedPrimaryCount}, exceeding max allowed ${MAX_PROSE_OMITTED_PRIMARY_ENTRIES}` );
  assert(!(unlinkedNoteBookPairs > MAX_UNLINKED_NOTE_BOOK_PAIRS),  `Ratchet failed: unlinked note-mentioned classical book pairs is ${unlinkedNoteBookPairs}, exceeding max allowed ${MAX_UNLINKED_NOTE_BOOK_PAIRS}` );
  assert(!(primarySourcePracticeCount < MIN_PRIMARY_SOURCE_PRACTICE_ENTRIES),  `Ratchet failed: primary-source practice entry count is ${primarySourcePracticeCount}, below min required ${MIN_PRIMARY_SOURCE_PRACTICE_ENTRIES}` );

  return validatorResult(
    "citations",
    errors,
    `${sources.length} sources and ${totalCitations} structured citations (${numericPageCount} numeric page >= 1, ${unpaginatedCitationCount} unpaginated, ${genericUmbrellaCount}/${MAX_GENERIC_UMBRELLA_CITATIONS} generic_umbrella, ${primarySourcePracticeCount} primary-source practices, ${umbrellaLinkedPracticeCount} umbrella_linked practices, ${secondaryLinkedPracticeCount} secondary_linked practices, ${proseOmittedPrimaryCount}/${MAX_PROSE_OMITTED_PRIMARY_ENTRIES} prose-omitted primary gaps, ${unlinkedNoteBookPairs}/${MAX_UNLINKED_NOTE_BOOK_PAIRS} unlinked note book pairs) across ${full.length} records verified with 100% 8-tier parity`
  );
}


// === Ritual Guides & Practice Integrity Validator (merged from check-ritual-guides.mjs) ===

const REQUIRED_WUDU_PRACTICE_IDS = [
  19, 76, 106, 109, 111, 113, 116, 117, 119, 122, 123, 125,
  126, 130, 137, 140, 156, 157, 158, 159, 180, 187, 191,
  192, 195, 198, 201, 207, 212, 213, 219, 240, 246, 248, 304,
  364, 478, 480, 577, 578, 638, 674, 685, 686, 688
];

// Entries that mention rak'ahs only descriptively (virtues/merits, burial rulings, or overview of Istikharah types)
const RAKAH_MENTION_ONLY_IDS = new Set([239, 266, 348, 379, 665]);

// Wave 8, Wave 10, Wave 14, Wave 18 & Round 31 audited classification regression locks
const AUDITED_PRACTICE_IDS = [95, 211, 248, 269, 282, 342, 419, 420, 422, 427, 429, 445, 466, 468, 702];
const AUDITED_REFERENCE_NOTE_IDS = [
  61, 62, 70, 212, 213, 221, 226, 233, 290, 310, 327, 332, 333, 334, 337, 340,
  341, 343, 346, 348, 379, 409, 411, 478, 494, 671, 679, 683, 690, 693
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
  { titleRe: /اللحية|لحية/, bodyRe: /(?:اللحية|لحية|الشارب|حلق)/, label: "لحية" },
  { titleRe: /المساجد|مساجد/, bodyRe: /(?:مسجد|المساجد|المسجد)/, label: "مساجد" },
  { titleRe: /سورة\s+/, bodyRe: /(?:سورة|القرآن|تلاوة|الآيات|تبارك|القدر|التوحيد|الفاتحة)/, label: "سورة" },
  { titleRe: /^خبر\s+/, bodyRe: /(?:خبر|روي|نزل|جبرئيل|النبي|رسول\s+الله|الإمام)/, label: "خبر" }
];

// Procedural ritual markers required for active أعمال ومناسك practice entries
const SEASONAL_AMAL_PROCEDURAL_RE = /(?:غسل|يغتسل|وضوء|يتوضأ|صلاة|يصلي|ركع|زيارة|يزور|سورة|صيام|يصوم|يستحب|يقرأ|يكبر|سجدة|تسبيح|تصدق|صدقة|اعتكاف|مصلاكم)/;

// Explicit multi-rak'ah post-ziyarah prescriptions (>2 rak'ahs) that must not be contradicted by ركعتي الزيارة
const ZIYARAH_EXPLICIT_MULTI_RAKAH_SPECS = [
  { label: "ست ركعات", textRe: /(?:فتصلي|فيصلي|يصلي|صلاة)\s+ست\s+ركعات/, guideRe: /ست\s+ركعات/ },
  { label: "أربع ركعات", textRe: /(?:فتصلي|فيصلي|يصلي|صلاة)\s+أربع\s+ركعات/, guideRe: /أربع\s+ركعات/ },
  { label: "ثماني ركعات", textRe: /(?:فتصلي|فيصلي|يصلي|صلاة)\s+ثماني\s+ركعات/, guideRe: /ثماني\s+ركعات/ }
];

// Explicit rak'ah structure keyword required in arabic_text for all صلوات ركعتية entries
const RAKAH_STRUCTURE_KEYWORD_RE = /ركع/;

// Canonical opening, closing, and minimum-length tuple tables: [id, minLen, opening, closing?]
// Wave 11 flagship Ziyarat & A'mal (strictEditorial: false)
const WAVE11_FLAGSHIP_CHECKS = [
  [229, 1500, "السلام عليك يا ولي الله، أنت أول مظلوم"], [236, 1500, "السلام على رسول الله"], [238, 1200, "السلام على أبي الأئمة وخليل النبوة"],
  [243, 1200, "الحمد لله الملك الحق المبين"], [271, 2000, "السلام عليك يا ولي الله وابن وليه"], [274, 1500, "السلام عليك يا أبا جعفر محمد بن علي"],
  [291, 1000, "السلام عليكما يا وليي الله"], [292, 1800, "السلام عليك يا أبا الحسن علي بن محمد"], [293, 1800, "السلام عليك يا مولاي يا أبا محمد الحسن بن علي"],
  [301, 1800, "السلام عليك يا خليفة الله"], [106, 900, "ليلة الرغائب"], [111, 1200, "ليلة النصف من شهر رجب"],
  [140, 1400, "أسحار شهر رمضان"], [159, 1600, "ليالي القدر المباركة"], [187, 1600, "يوم عرفة"],
  [192, 1500, "يوم عيد الغدير"], [240, 1200, "يستحب الدخول إلى مسجد الكوفة"]
];

// Waves 13B–18 restored entries (strictEditorial: true)
const STRICT_RESTORED_CHECKS = [
  [77, 22000, "المناجاة الخمس عشرة للإمام علي بن الحسين زين العابدين", "برحمتك يا أرحم الراحمين ويا أكرم الأكرمين"], [78, 1900, "إلهي ألبستني الخطايا ثوب مذلتي", "وتقبل توبتي وكفر خطيئتي بمنك ورحمتك يا أرحم الراحمين"],
  [79, 1200, "إلهي إليك أشكو نفسا بالسوء أمارة", "وعن المعاصي عاصما برأفتك ورحمتك يا أرحم الراحمين"], [80, 1500, "إلهي أتراك بعد الإيمان بك تعذبني", "ووفيت كل نفس ما كسبت وهم لا يظلمون"],
  [81, 1450, "يا من إذا سأله عبد أعطاه", "وتجلو به عن بصيرتي غشوات العمى برحمتك يا أرحم الراحمين"], [82, 1650, "إلهي إن كان قل زادي في المسير إليك", "من العذاب والنقمة برحمتك يا أرحم الراحمين"],
  [83, 1500, "إلهي أذهلني عن إقامة شكرك تتابع طولك", "يا عظيم يا كريم برحمتك يا أرحم الراحمين"], [84, 950, "اللهم ألهمنا طاعتك وجنبنا معصيتك", "إنك على كل شيء قدير وبالإجابة جدير برحمتك يا أرحم الراحمين"],
  [85, 1750, "سبحانك ما أضيق الطرق على من لم تكن دليله", "يا نعيمي وجنتي ويا دنياي وآخرتي يا أرحم الراحمين"], [86, 1650, "إلهي من ذا الذي ذاق حلاوة محبتك", "واجعلني من أهل الإسعاد والحظوة عندك يا مجيب يا أرحم الراحمين"],
  [87, 920, "إلهي ليس لي وسيلة إليك إلا عواطف رأفتك", "ولا تبلني بالخيبة والخسران يا سميع الدعاء يا أرحم الراحمين"], [88, 1550, "إلهي كسري لا يجبره إلا لطفك وحنانك", "واكنفه تحت ظلك الظليل يا كريم يا جميل يا أرحم الراحمين"],
  [89, 1650, "إلهي قصرت الألسن عن بلوغ ثنائك", "يا عظيم يا جليل يا كريم يا منيل برحمتك ومنك يا أرحم الراحمين"], [90, 1450, "إلهي لولا الواجب من قبول أمرك", "فأنجز لنا ما وعدتنا يا ذاكر الذاكرين ويا أرحم الراحمين"],
  [91, 1350, "اللهم يا ملاذ اللائذين ويا معاذ العائذين", "وأن تحوينا في أكناف عصمتك برأفتك ورحمتك يا أرحم الراحمين"], [92, 900, "إلهي أسكنتنا دارا حفرت لنا حفر مكرها", "برحمتك يا أرحم الراحمين ويا أكرم الأكرمين"],
  [19, 2200, "أعمال يوم الجمعة المبارك", "فإن الصدقة في ليلة الجمعة ويومها تضاعف أضعافا كثيرة"], [96, 2600, "شهر رجب الأصب من أشرف الشهور الحرم", "والتصدق على الفقراء والمساكين وصلة الأرحام"],
  [116, 2600, "يوم السابع والعشرين من شهر رجب هو يوم المبعث النبوي الشريف", "وأن تقضي حوائجي للدنيا والآخرة يا أرحم الراحمين"], [119, 1900, "شهر شعبان المعظم شهر شريف", "وصيام أيام منه ولا سيما الأيام البيض والخميس والاثنين"],
  [130, 2000, "شهر رمضان المبارك هو شهر الله الأعظم", "سبحان العلي الأعلى، سبحانه وبحمده، سبحانه وتعالى"], [148, 2800, "إن الله وملائكته يصلون على النبي", "وملائكتك وعبادك الصالحين برحمتك يا أرحم الراحمين"],
  [160, 2100, "ليلة التاسع عشر من شهر رمضان المبارك", "أو عافية أو بلاء أو بؤس أو نعماء، إنك سميع الدعاء"], [180, 3600, "يوم دحو الأرض هو اليوم الخامس والعشرون من شهر ذي القعدة", "والاجتماع على ذكر الله تعالى والصدقة على الفقراء"],
  [186, 2700, "ليلة عرفة هي ليلة التاسع من شهر ذي الحجة", "أن من زاره في ليلة عرفة وقاه الله شر سنته"], [191, 2400, "ليلة ويوم عيد الأضحى المبارك", "الله أكبر على ما رزقنا من بهيمة الأنعام، والحمد لله على ما أبلانا"],
  [198, 1500, "يوم الأربعين هو اليوم العشرون من شهر صفر", "ومواساة الزائرين وخدمتهم والتصدق في سبيل الله تعالى"], [201, 2100, "يوم السابع عشر من شهر ربيع الأول", "وإظهار الفرح والتهنئة وتعظيم هذا العيد المبارك"],
  [426, 2200, "التعقيبات المختصة بصلاة الصبح", "من خلفهم سدا فأغشيناهم فهم لا يبصرون"], [109, 1450, "ليلة الثالث عشر من شهر رجب الأصب", "فإنه غير منقوص ما أعطيت، وزدني من فضلك يا كريم"],
  [110, 1300, "يوم الثالث عشر من شهر رجب هو أول الأيام البيض", "والاستغفار والصلاة على محمد وآل محمد الطيبين الطاهرين"], [114, 1650, "اليوم الخامس والعشرون من شهر رجب هو يوم استشهاد", "وتفريج الكروب وقضاء الحوائج بالتوسل به عليه السلام"],
  [117, 1350, "آخر يوم من شهر رجب الأصب", "يعطى ثواب الصديقين ويستجاب دعاؤه بإذن الله تعالى"], [122, 1250, "الليلة الأولى من شهر شعبان المعظم", "والصلاة على محمد وآل محمد والتهيؤ لصيام هذا الشهر المبارك"],
  [123, 1250, "اليوم الأول من شهر شعبان المعظم", "وقراءة الصلوات الشعبانية عند الزوال والمناجاة الشعبانية بخشوع وإقبال"], [125, 1100, "ليلة الثالث عشر من شهر شعبان المعظم", "ودعاء كميل والاستغفار والتضرع إلى الله تعالى في قضاء الحوائج وغفران الذنوب"],
  [126, 3500, "ليلة النصف من شهر شعبان المعظم هي أفضل الليالي", "اغفر لي العظيم فإنه لا يغفر الذنب العظيم إلا الرب العظيم"], [127, 1500, "يوم النصف من شهر شعبان المعظم هو يوم عيد مولد", "وتجديد البيعة لإمام الزمان عجل الله تعالى فرجه الشريف"],
  [137, 2650, "ليالي شهر رمضان المبارك هي أشرف ليالي السنة", "ومن كل سوء يا لا إله إلا أنت بحق لا إله إلا أنت فنجنا"], [155, 1350, "اليوم السادس من شهر رمضان المبارك", "من الذكر وتلاوة القرآن بارك الله له في يومه وتقبل عمله"],
  [156, 1500, "الأيام البيض من شهر رمضان المبارك", "من الاستغفار والتوبة وصلة الرحم وتلاوة القرآن الكريم"], [157, 1650, "ليلة الخامس عشر من شهر رمضان المبارك", "وتهنئة المؤمنين بمولد الإمام الحسن المجتبى عليه السلام"],
  [158, 1000, "ليلة السابع عشر من شهر رمضان المبارك", "والإكثار من الصلاة على محمد وآل محمد عليهم السلام"], [173, 1600, "الليلة الثالثة والعشرون من شهر رمضان المبارك", "وتعظيم نهارها كليلها بالعبادة والذكر والدعاء"],
  [194, 1750, "شهر محرم الحرام هو شهر حزن أهل البيت عليهم السلام", "بثأره مع وليه الإمام المهدي من آل محمد عليهم السلام"], [195, 2250, "ليلة الأول من شهر محرم ويومه هما مستهل السنة", "بعد إذ هديتنا وهب لنا من لدنك رحمة إنك أنت الوهاب"],
  [199, 1250, "يوم الثامن والعشرين من شهر صفر هو يوم وفاة خاتم", "النبي الأكرم صلى الله عليه وآله وإلى أهل بيته عليهم السلام"], [200, 1250, "ليلة الأول من شهر ربيع الأول هي ليلة المبيت", "وذكر الله تعالى وشكره على نعمة الإسلام والولاية"],
  [205, 1900, "يوم العشرين من شهر جمادى الآخرة هو يوم عيد مبارك", "والتهنئة بمولدها الشريف، وقراءة تسبيحها المأثور"], [207, 1850, "اليوم الأول من كل شهر قمري له أعمال شريفة مأثورة", "رب لا تذرني فردا وأنت خير الوارثين"],
  [498, 1700, "صلاة الإمام الحجة المهدي عجل الله تعالى فرجه الشريف في مسجد جمكران", "تعجيل فرج وليه وقضاء حوائجه للدنيا والآخرة"], [61, 1490, "آيات الاسم الأعظم المأثورة عن أهل البيت عليهم السلام", "يسبح له ما في السماوات والأرض وهو العزيز الحكيم"],
  [62, 1230, "ذكر خمس آيات من الاسم الأعظم المشتملة على التهليل المبارك", "كفاه الله تعالى ما أهمه ويسر له أمره وقضى حاجته بإذنه"], [94, 170, "إلهي كفى بي عزا أن أكون لك عبدا", "أنت كما أحب فاجعلني كما تحب"],
  [113, 7800, "عمل أم داود في يوم النصف من شهر رجب الأصب", "ولو بقدر رأس الذبابة دموعا، فإن ذلك من علامة الإجابة"], [147, 4300, "التسبيحات العشر المأثورة في كل يوم من شهر رمضان المبارك", "وسلام على المرسلين، والحمد لله رب العالمين"],
  [212, 1330, "آداب السفر المأثورة عن أهل البيت عليهم السلام", "سأل الله خيرها وتعوذ به من شرها"], [213, 1230, "آداب الزيارة المأثورة التي ذكرها العلماء الأعلام", "ويسأل الله تعالى أن لا يجعله آخر العهد من زيارته"],
  [215, 1010, "اللهم إن هذه بقعة طهرتها وعقوة شرفتها ومعالم زكيتها", "وحسن الإقبال عليك، برحمتك يا أرحم الراحمين"], [222, 820, "السلام على رسول الله، السلام على نبي الله", "واجعلنا معهم في الدنيا والآخرة برحمتك يا أرحم الراحمين"],
  [246, 2980, "أعمال مسجد السهلة المعظم، وهو من أعظم المساجد المباركة", "ويكثر من الاستغفار والتضرع وطلب الحوائج للدنيا والآخرة"], [251, 900, "اللهم صل على محمد وآل محمد، وصل على الحسين المظلوم الشهيد", "والمستشهدين بين يدي وليه القائم بأمرك يا أرحم الراحمين"],
  [272, 940, "السلام عليك يا أبا الحسن موسى بن جعفر الكاظم", "فاشفع لي عند ربك، السلام عليك ورحمة الله وبركاته"], [275, 990, "اللهم صل على محمد بن علي الإمام التقي النقي الرضي المرضي", "فاشفع لي عند ربك، السلام عليك ورحمة الله وبركاته"],
  [276, 420, "اللهم صل على محمد بن علي، باب المراد، وعلم الرشاد", "وتقضي بها حوائجنا للدنيا والآخرة يا رب العالمين"], [279, 960, "السلام عليكما يا أولياء الله، السلام عليكما يا حجج الله", "فاشفعا لي عند ربكما، السلام عليكما ورحمة الله وبركاته"],
  [303, 860, "اللهم صل على وليك والمنتظر لعدلك", "مخافة أحد من الخلق، برحمتك يا أرحم الراحمين"], [322, 340, "اللهم صل على علي بن موسى الرضا المرتضى", "متواصلة متواترة مترادفة، كأفضل ما صليت على أحد من أوليائك"],
  [324, 650, "اللهم صل على علي بن محمد، وصي الأوصياء، وإمام الأتقياء", "على أحد من أوليائك وذرية أنبيائك يا إله العالمين"], [342, 2390, "في بيان حنوط الميت وكيفية الصلاة عليه كما ورد في الأخبار المأثورة", "ربنا آتنا في الدنيا حسنة وفي الآخرة حسنة وقنا عذاب النار"],
  [343, 1040, "في آداب تشييع الجنازة والأذكار المأثورة فيها عن أهل البيت عليهم السلام", "ويسأل الله تعالى للميت التثبيت عند المسألة والرحمة والرضوان"], [374, 1310, "السلام على أولياء الله وأصفيائه، السلام على أمناء الله وأحبائه", "السلام عليكم أئمة الهدى ومصابيح الدجى ورحمة الله وبركاته"],
  [479, 670, "كيفية الاستخارة بالتسبيح المنسوب إلى إمام العصر عجل الله تعالى فرجه", "وليتوكل المؤمن على الله تعالى في جميع أموره فإن من توكل على الله كفاه"], [645, 560, "إلهي أنت الصاحب في السفر، والخليفة في الأهل والمال والولد", "إنك على كل شيء قدير يا أرحم الراحمين"],
  [649, 620, "إلهي طال شوقي إلى بيتك الحرام، وإلى مشاهد نبيك وأوليائك الكرام", "يا كريم يا وهاب يا أرحم الراحمين"], [683, 1280, "في بيان أحكام العقيقة وآدابها المأثورة عن أهل البيت عليهم السلام", "يكسر عظمها ويقطع لحمها وتصنع بها بعد الذبح ما شئت"],
  [25, 2600, "اللهم أنت الذي استجبت لآدم وحواء", "وأن تستجيب لي دعائي وتقضي حاجتي يا أرحم الراحمين"], [68, 1550, "يا أسمع السامعين، يا أبصر الناظرين", "واجعلني من أتباعه وأشياعه والراضين بفعله برحمتك يا أرحم الراحمين"],
  [76, 2100, "سلام الله الكامل التام الشامل العام", "سل الله تعالى في نجح طلبتي وإجابة دعوتي وكشف كربتي"], [176, 1500, "اللهم رب شهر رمضان الذي أنزلت فيه القرآن", "فإنه لا يغفرها غيرك يا ذا الجلال والإكرام"],
  [208, 850, "روي أنه يستحب في الليلة الأولى من كل شهر قمري أن يصلي ركعتين", "وصل على محمد وآل محمد برحمتك يا أرحم الراحمين"], [214, 1430, "اللهم إني وقفت على باب من أبواب بيوت نبيك", "اللهم اغفر لي وارحمني وتب علي إنك أنت التواب الرحيم"],
  [218, 2400, "يا ممتحنة امتحنك الله الذي خلقك قبل أن يخلقك", "وكفى بالله شهيدا وحسيبا وجازيا ومثيبا"], [219, 1990, "أشهد أن لا إله إلا الله وحده لا شريك له", "وبلغ روح نبيك محمد وآله مني تحية وسلاما كثيرا"],
  [224, 1500, "السلام عليك يا عم رسول الله صلى الله عليه وآله", "ولا يسعد من عاداكم، السلام عليك ورحمة الله وبركاته"], [225, 1700, "السلام على رسول الله، السلام على نبي الله", "أشهد أنكم لنا فرط ونحن بكم لاحقون"],
  [230, 1180, "اللهم إني زرت هذا الإمام مقرا بإمامته", "وأدخلني في شفاعته، برحمتك يا أرحم الراحمين"], [231, 1280, "السلام عليك يا أبا عبد الله، السلام عليك يا ابن رسول الله", "وسلم تسليما كثيرا، والسلام عليك ورحمة الله وبركاته"],
  [247, 1550, "إلهي قد مد إليك الخاطئ المذنب يديه بحسن ظنه بك", "اغفر لي وارحمني يا أرحم الراحمين وخير الغافرين"], [248, 1150, "اللهم يا ذا المنن السابغة، والآلاء الوازعة", "وارحم عبدك الصالح صعصعة بن صوحان برحمتك يا أرحم الراحمين"],
  [260, 2200, "السلام عليك يا ابن رسول الله، السلام عليك يا ابن أمير المؤمنين", "وفزتم فوزا عظيما، فيا ليتني كنت معكم فأفوز معكم"], [277, 1350, "السلام عليكما يا وليي الله، السلام عليكما يا حجتي الله", "واجعل فرجنا مع فرجهم يا أرحم الراحمين"],
  [281, 1200, "السلام عليك يا أمير المؤمنين ووصي رسول رب العالمين", "على ولاية أمير المؤمنين والأئمة الطاهرين برحمتك يا أرحم الراحمين"], [284, 1650, "السلام على رسول الله محمد بن عبد الله خاتم النبيين", "ويصلي ركعتين عند قبره هدية له، ويدعو الله تعالى بحاجته"],
  [287, 3800, "اللهم إني أسألك يا الله الدائم في ملكه", "وصلى الله على أطيب المرسلين محمد وآله الطاهرين"], [328, 920, "السلام عليك أيها السيد الزكي الطاهر الولي والداعي الحفي", "الطيبين الطاهرين، والسلام عليك ورحمة الله وبركاته"],
  [364, 1200, "لا إله إلا الله الحليم الكريم، لا إله إلا الله العلي العظيم", "وأن تجعلني من عتقائك وطلقائك من النار برحمتك يا أرحم الراحمين"], [373, 1950, "أيها الناس، إن يومكم هذا يوم يثاب فيه المحسنون", "وصلى الله على سيدنا محمد وآله الطيبين الطاهرين، والسلام عليكم ورحمة الله وبركاته"],
  [375, 990, "اللهم إنك قلت وقولك الحق", "وتب علي إنك أنت التواب الرحيم، برحمتك يا أرحم الراحمين"], [378, 2200, "اللهم عرفني نفسك، فإنك إن لم تعرفني نفسك لم أعرف نبيك", "وتوفنا على ملته، واحشرنا في زمرته، برحمتك يا أرحم الراحمين"],
  [383, 1450, "السلام على رسول الله أمين الله على وحيه وعزائم أمره", "في قضاء حوائجي وغفران ذنوبي، السلام عليك ورحمة الله وبركاته"], [482, 750, "يا حي يا قيوم، يا لا إله إلا أنت برحمتك أستغيث", "ويسأل الله تعالى حاجته فإنها تقضى بإذن الله تعالى"],
  [492, 650, "لا حول ولا قوة إلا بالله العلي العظيم", "واقض حاجتي عاجلا غير آجل برحمتك يا أرحم الراحمين"], [493, 780, "اللهم إني أسألك باسمك العظيم الأعظم", "إنك على كل شيء قدير، برحمتك يا أرحم الراحمين"],
  [502, 820, "اللهم إني أستغفرك من كل ذنب أذنبته وخطيئة أخطأتها", "إنك أنت التواب الرحيم، برحمتك يا أرحم الراحمين"], [503, 740, "أستغفر الله الذي لا إله إلا هو الحي القيوم وأتوب إليه", "واغفر لي ولوالدي وللمؤمنين والمؤمنات برحمتك يا أرحم الراحمين"],
  [505, 2200, "روي عن الإمام الحسن العسكري عليه السلام في صلوات أيام الأسبوع", "واقض حوائجي للدنيا والآخرة برحمتك يا أرحم الراحمين"], [68, 1550, "يا أسمع السامعين، يا أبصر الناظرين", "واجعلني من أتباعه وأشياعه والراضين بفعله برحمتك يا أرحم الراحمين"],
  [176, 1500, "يصلي المؤمن في ليالي شهر رمضان المبارك ألف ركعة", "فإنه لا يغفرها غيرك يا ذا الجلال والإكرام"], [185, 1150, "يستحب في اليوم الأول من شهر ذي الحجة أعمال شريفة مأثورة", "حسبي حسبي حسبي من سؤالي علمك بحالي، فإن الله تعالى يكفيه شره"],
  [208, 850, "روي أنه يستحب في الليلة الأولى من كل شهر قمري أن يصلي ركعتين", "وصل على محمد وآل محمد برحمتك يا أرحم الراحمين"], [247, 1550, "إلهي قد مد إليك الخاطئ المذنب يديه بحسن ظنه بك", "اغفر لي وارحمني يا أرحم الراحمين وخير الغافرين"],
  [248, 1150, "اللهم يا ذا المنن السابغة، والآلاء الوازعة", "وارحم عبدك الصالح صعصعة بن صوحان برحمتك يا أرحم الراحمين"], [281, 1200, "يستحب لمن زار الإمامين الكاظمين عليهما السلام أن يذهب إلى مسجد براثا", "على ولاية أمير المؤمنين والأئمة الطاهرين برحمتك يا أرحم الراحمين"],
  [284, 1650, "السلام على رسول الله محمد بن عبد الله خاتم النبيين", "ويصلي ركعتين عند قبره هدية له، ويدعو الله تعالى بحاجته"], [364, 1200, "يرفع المصلي يديه في قنوت صلاة الوتر ويقول", "وأن تجعلني من عتقائك وطلقائك من النار برحمتك يا أرحم الراحمين"],
  [373, 1950, "أيها الناس، إن يومكم هذا يوم يثاب فيه المحسنون", "وصلى الله على سيدنا محمد وآله الطيبين الطاهرين، والسلام عليكم ورحمة الله وبركاته"], [482, 750, "يا حي يا قيوم، يا لا إله إلا أنت برحمتك أستغيث", "ويسأل الله تعالى حاجته فإنها تقضى بإذن الله تعالى"],
  [492, 650, "لا حول ولا قوة إلا بالله العلي العظيم", "واقض حاجتي عاجلا غير آجل برحمتك يا أرحم الراحمين"], [493, 780, "اللهم إني أسألك باسمك العظيم الأعظم", "إنك على كل شيء قدير، برحمتك يا أرحم الراحمين"],
  [501, 1700, "اللهم ارحمني بترك المعاصي أبدا ما أبقيتني", "ولا يؤتيه إلا أنت، ولا حول ولا قوة إلا بالله العلي العظيم"], [502, 820, "اللهم إني أستغفرك من كل ذنب أذنبته وخطيئة أخطأتها", "إنك أنت التواب الرحيم، برحمتك يا أرحم الراحمين"],
  [503, 740, "أستغفر الله الذي لا إله إلا هو الحي القيوم وأتوب إليه", "واغفر لي ولوالدي وللمؤمنين والمؤمنات برحمتك يا أرحم الراحمين"], [505, 2200, "روي عن الإمام الحسن العسكري عليه السلام في صلوات أيام الأسبوع", "واقض حوائجي للدنيا والآخرة برحمتك يا أرحم الراحمين"],
  [526, 550, "بسم الله النور، بسم الله نور النور، بسم الله نور على نور", "وعلى السراء والضراء مشكور، وصلى الله على سيدنا محمد وآله الطاهرين"], [527, 400, "روي عن الإمام الصادق عليه السلام أنه كان إذا حم يحل أزرار قميصه", "أعوذ بالله العظيم من شر كل عرق نعار، ومن شر حر النار"],
  [528, 420, "روي عن الإمام الباقر عليه السلام للحمى أنه يكتب على ثلاث ورقات", "ألا له الخلق والأمر تبارك الله رب العالمين"], [532, 600, "أفحسبتم أنما خلقناكم عبثا وأنكم إلينا لا ترجعون", "ويؤذن في أذنه اليمنى ويقام في أذنه اليسرى، فإنها تزول عنه بإذن الله تعالى"],
  [549, 750, "أصبحت اللهم معتصما بذمامك المنيع الذي لا يطاول ولا يحاول", "من بين أيديهم سدا ومن خلفهم سدا فأغشيناهم فهم لا يبصرون"], [620, 600, "يا من أظهر الجميل وستر القبيح، يا من لم يؤاخذ بالجريرة", "أن لا تشوه خلقي بالنار"],
  [630, 1350, "بسم الله وبالله، سددت أفواه الجن والإنس والشياطين", "فسيكفيكهم الله وهو السميع العليم، وصلى الله على محمد وآله الطاهرين"], [678, 450, "ألم نشرح لك صدرك، ووضعنا عنك وزرك", "فإذا فرغت فانصب، وإلى ربك فارغب"],
  [688, 700, "أستخير الله برحمته خيرة في عافية", "ثم يستخير بالمصحف الشريف أو بالسبحة وفق الطريقة المأثورة"], [702, 2500, "يستحب في يوم عيد الفطر المبارك أعمال شريفة مأثورة", "وإدخال السرور على المؤمنين وصلة الأرحام"],
  [181, 370, "يستحب أن يصلي المؤمن في كل ليلة", "شارك الحجاج في ثوابهم وإن لم يحج"], [209, 890, "ركعتان: يقرأ في الركعة الأولى بعد سورة", "رب لا تذرني فردا وأنت خير الوارثين"],
  [211, 430, "روي عن النبي الأكرم صلى الله عليه", "وبارك له في بدنه ورزقه بإذنه تعالى"], [307, 450, "اللهم كن لوليك الحجة بن الحسن صلواتك", "والمستشهدين بين يديه، برحمتك يا أرحم الراحمين"],
  [345, 280, "ورد عن أهل البيت عليهم السلام أنه", "على تشييع جنازته والدعاء له بالرحمة والمغفرة"], [354, 320, "اللهم إني أسألك باسمك العظيم الأعظم، يا", "والمعوذتين سبع مرات مع التصدق على الفقراء"],
  [355, 320, "يا مخفض الجبال ومذيب الحديد لداود عليه", "للمؤمنين، وصلى الله على محمد وآله الطاهرين"], [359, 270, "يضع يده على موضع الألم ويقرأ", "سكن في الليل والنهار وهو السميع العليم"],
  [360, 290, "يمسح بيده على بطنه ويقول ثلاث مرات", "فإني عبدك وابن عبديك أتقلب في قبضتك"], [361, 350, "يا فارج الهم، وكاشف الغم، يا رحمن", "ببليتي، واقض حاجتي برحمتك يا أرحم الراحمين"],
  [366, 440, "سبحان من لا يعتدي على أهل مملكته", "علينا خزائن علومك برحمتك يا أرحم الراحمين"], [429, 360, "روي عن الإمام الصادق عليه السلام أن", "شقيا محي من الأشقياء وكتب من السعداء"],
  [430, 270, "اللهم إني أسألك بحق محمد وآل محمد", "في رزقي، والشكر لك أبدا ما أبقيتني"], [436, 670, "كيفية سجدة الشكر أن يخر ساجدا لله", "بكفه موضع سجوده ويمسح به وجهه وصدره"],
  [437, 530, "روي أن الإمام موسى بن جعفر الكاظم", "إني ظلمت نفسي فاغفر لي» ثلاث مرات"], [441, 440, "روي عن أبي عبد الله الصادق عليه", "وأن تتوب علي إنك أنت التواب الرحيم"],
  [459, 370, "بسم الله الرحمن الرحيم، يا عزيز ذو", "أمر الدنيا والآخرة، برحمتك يا أرحم الراحمين"], [472, 270, "ركعتان يقرأ في الركعة الأولى بعد سورة", "قبره نورا وفسحة وسرورا إلى يوم القيامة"],
  [478, 1530, "الاستخارة في اللغة والشرع هي طلب الخير", "له مع حسن الظن بالله والتسليم لأمره"], [480, 1490, "من كيفيات الاستخارة بالقرآن الكريم أن يتوضأ", "أموره، فإن من توكل على الله كفاه"],
  [483, 340, "ركعتان يقرأ في الركعة الأولى بعد الفاتحة", "وتفرج كربي وتقضي حاجتي يا أرحم الراحمين"], [484, 300, "أربع ركعات بتسليمتين، يقرأ في كل ركعة", "عسري يسرا، إنك على كل شيء قدير"],
  [487, 340, "يصلي ركعتين يقرأ في كل ركعة بعد", "على محمد وآل محمد وأن تقضي حاجتي"], [504, 250, "ركعتان يقرأ في كل ركعة بعد سورة", "محمد وآل محمد ويسأل الله العفو والمغفرة"],
  [511, 220, "يضع يده على موضع الألم ويقرأ ثلاث", "ما به من أذى، إنك رحيم قدير"], [512, 590, "يمسح باليد على الأذن ويقرأ أواخر سورة", "ما في السماوات والأرض وهو العزيز الحكيم"],
  [513, 310, "يضع إصبعه على موضع الألم ويقرأ سورة", "الكافي، بسم الله المعافي، اسكن بإذن الله"], [524, 430, "يقرأ للمرأة عند عسر الولادة الآيات المباركات", "سهل ويسر ولادتها برحمتك يا أرحم الراحمين"],
  [529, 260, "قلنا يا نار كوني بردا وسلاما على", "بحولك وقوتك وجبروتك يا إله الحق آمين"], [534, 270, "يقرأ عند النوم وبعد الطعام", "العليم، وصلى الله على محمد وآله الطاهرين"],
  [539, 280, "يمسح بيده على ساقيه ويقرأ سبع مرات", "كل وجع وضعف برحمتك يا أرحم الراحمين"], [542, 290, "يمسح بيده على عينيه بعد صلاة الفجر", "وبصري واجعلهما الوارث مني يا أرحم الراحمين"],
  [547, 340, "يقرأ عند الخروج أو عند النوم آية", "مستورا، فالله خير حافظا وهو أرحم الراحمين"], [551, 330, "أصبحنا وأصبح الملك لله، والحمد لله رب", "يومي هذا صلاحا وأوسطه فلاحا وآخره نجاحا"],
  [554, 430, "بسم الله وبالله ومن الله وإلى الله", "فإنه لا حول ولا قوة إلا بك"], [560, 380, "اللهم باسمك أموت وأحيا، اللهم إني أسلمت", "أرسلتها فاحفظها بما تحفظ به عبادك الصالحين"],
  [568, 420, "بسم الله آمنت بالله، توكلت على الله", "ملتك وملة رسولك صلى الله عليه وآله"], [574, 270, "اللهم تقبل مني صلاتي، وارفع درجتي، وحط", "سيئاتي وتقبل حسناتي إنك أنت الغفور الرحيم"],
  [595, 410, "اللهم إني أسألك يا من لا تراه", "عملي خواتيمه، واقض حاجتي يا أرحم الراحمين"], [597, 350, "«أسأل الله العظيم رب العرش العظيم أن", "كفارة لذنوبي ورفعا لدرجاتي يا أرحم الراحمين"],
  [600, 270, "سبحان الملك القدوس رب الملائكة والروح، جللت", "كل مخوف ومكروه برحمتك يا أرحم الراحمين"], [622, 370, "اللهم إني أسألك بكل اسم هو لك", "الدنيا والآخرة، إنك على كل شيء قدير"],
  [625, 590, "شكا عبد الرحمن بن سيابة إلى الإمام", "غني عن عذابي وأنا فقير إلى رحمتك"], [626, 300, "يا من تكفي من كل شيء ولا", "نفسي، ورغبتي فيما عندك يا أرحم الراحمين"],
  [633, 1000, "بسم الله الرحمن الرحيم، بسم الله، إني", "السلاطين والظلمة والشياطين والآفات بإذن الله تعالى"], [641, 310, "اللهم إني أسألك الثبات في الأمر، والعزيمة", "وأستغفرك لما تعلم إنك أنت علام الغيوب"],
  [656, 360, "لا إله إلا الله الحليم الكريم، لا", "هم فرجا، وارزقني من حيث لا أحتسب"], [674, 330, "يتوضأ وينام على جانبه الأيمن، ويقرأ سورة", "كاذبة، نافعة غير ضارة، يا علام الغيوب"],
  [681, 300, "يقرأ للمرأة عند المخاض سورة القدر وسورة", "واحفظها ومولودها بعافيتك ورحمتك يا أرحم الراحمين"], [682, 540, "يستحب ذبح العقيقة عن المولود في اليوم", "وآل محمد وتقبل من فلان بن فلان"],
  [693, 360, "يستحب للمؤمن أن يكتب «بسم الله الرحمن", "فيه البركة ويدفع الله عنه السوء والآفات"], [18, 5600, "ليلة الجمعة ليلة شريفة عظيمة الفضل", "وطاعته كمحمد صلى الله عليه وآله"],
  [37, 1550, "وقت عصر يوم الجمعة من أشرف", "ظهورك والفرج فيه للمؤمنين على يدك"], [70, 700, "روي في خبر جبرئيل عليه السلام", "أعوذ بك أن أذل أو أخزى"],
  [108, 1150, "اليوم الأول من شهر رجب يوم", "ولا قوة إلا بالله العلي العظيم"], [112, 1350, "يوم النصف من شهر رجب يوم", "أن تصلي على محمد وأهل بيته"],
  [115, 1100, "ليلة السابع والعشرين من شهر رجب", "ثم اقرأ ما شئت من الدعاء."], [161, 1100, "ليلة الحادي والعشرين من شهر رمضان", "ولا تفعل بي ما أنا أهله"],
  [172, 1350, "من بقية أعمال ليلة الحادي والعشرين", "من شعر وشمر الميزر وطوى فراشه"], [174, 1400, "آخر ليلة من شهر رمضان ليلة", "ذنوبنا وتقبل منا صلواتنا وصيامنا وقيامنا"],
  [175, 900, "اليوم الثلاثون من شهر رمضان هو", "مغفرتك والفوز بالجنة والنجاة من النار"], [178, 1600, "ليلة عيد الفطر ليلة شريفة لا", "خفت الرد فكن أسير الحزن الطويل"],
  [204, 700, "يوم الثالث من جمادى الثانية هو", "المكرمين من أهل السموات وأهل الأرضين"], [210, 1350, "يوم النيروز يوم مبارك روى فيه", "أحتاج إليه يا ذا الجلال والإكرام"],
  [226, 950, "يستحب لزائر المدينة المنورة أن يزور", "أمر الدنيا والآخرة يا أرحم الراحمين"], [671, 900, "سورة الملك — وهي سورة «تبارك", "في قبري، برحمتك يا أرحم الراحمين»."]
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
const TRUNCATED_GUIDE_CLAUSE_RE = /(?:(?:^|[\s،؛:])(?:قول|قائلاً|قراءة\s+دعاء|دعاء|وقراءة|ففي|فقد|وفي|في|من|على|إلى|عن|عقب|عند\s+كل|أن\s+من|التي\s+خُ?صّ?ت|وسور|وسورة|وسورة\s+التوحيد|ودعاء|وتعظيم|وتفطير|والأسطوانة|هذا|هذه|بعطش|بإسباغ|يعترف|ويقول|عليه|عليهم|أمير|الإمام|شدة|تمام|الدنيا|ويقول\s+بعدها|غفر\s+الله|مرة\s+والتوحيد|الفاتحة|الموزعة|القدر|ثلاث|التصدق|وهي|سورة\s+التوحيد|الآيات\s+الكريمة)\s*(?:؛|،\s*مع\s+استكمال)|سبعين\s+مرة\s*،\s*مع\s+استكمال)/;

export function validateRitualGuides(datasets) {
  const { errors, assert, check } = createAssert();
  const { full, index } = datasets ?? loadCoreDatasets();

  const fullById = new Map(full.map(item => [item.id, item]));
  const indexById = new Map(index.map(item => [item.id, item]));

  // 1. Enforce requires_wudu: true on all audited rak'ah-prescribing practices
  for (const id of REQUIRED_WUDU_PRACTICE_IDS) {
    const item = fullById.get(id);
    if (!check(item, `ID ${id}: missing from data/mafatih_full.json`)) continue;
    assert(item.requires_wudu === true, `ID ${id} (${item.title}): rak'ah-prescribing practice must have requires_wudu === true`);
    const idxItem = indexById.get(id);
    assert(!(idxItem && idxItem.requires_wudu !== true), `ID ${id} (${item.title}): mafatih_index.json must mirror requires_wudu === true`);
  }

  let practiceCount = 0;
  for (const item of full) {
    const id = item.id;
    const perf = typeof item.guide?.performance === "string" ? item.guide.performance : "";
    const niyyah = typeof item.guide?.niyyah === "string" ? item.guide.niyyah : "";
    const text = typeof item.arabic_text === "string" ? item.arabic_text.trim() : "";

    // 2. Reject "بحسب عنوانه" and templated boilerplate phrasing in guide.performance
    assert(VALID_ENTRY_KINDS.has(item.entry_kind), `ID ${id}: invalid entry_kind ${JSON.stringify(item.entry_kind)}`);
    assert(!(perf.includes("بحسب عنوانه")), `ID ${id}: guide.performance contains banned meta-template phrase 'بحسب عنوانه'`);
    assert(!(BOILERPLATE_GUIDE_SUFFIX_RE.test(perf)), `ID ${id}: guide.performance contains banned boilerplate placeholder suffix`);
    assert(!(item.guide?.waking !== undefined), `ID ${id} (${item.title}): guide must not contain morning-waking boilerplate (guide.waking)`);
    assert(!(typeof item.guide?.closing === "string" && item.guide.closing.includes("سجدة الشكر")), `ID ${id} (${item.title}): guide.closing must not contain سجدة الشكر boilerplate`);

    // 3. Reject malformed nested guillemets in guide strings
    assert(!(NESTED_GUILLEMET_RE.test(perf)), `ID ${id}: guide.performance contains nested guillemets`);
    assert(!(NESTED_GUILLEMET_RE.test(niyyah)), `ID ${id}: guide.niyyah contains nested guillemets`);

    // 3b. Reject truncated dangling clauses in guide.performance
    const truncGuideMatch = perf.match(TRUNCATED_GUIDE_CLAUSE_RE);
    assert(!truncGuideMatch, `ID ${id}: guide.performance contains truncated/dangling clause '${truncGuideMatch?.[0]?.trim()}'`);

    // 3b2. Reject tautological باب «TITLE» repeating the entry's own title in guide.performance
    const rawTitle = (item.title || "").trim();
    if (rawTitle) {
      for (const babMatch of perf.matchAll(/باب\s*«([^»]+)»/g)) {
        assert(babMatch[1].trim() !== rawTitle, `ID ${id} (${item.title}): guide.performance contains tautological chapter reference باب «${rawTitle}»`);
      }
    }

    // 3b3. Reject after_ziyarah on farewell (وداع) or narrative arrival (قدوم) titles
    const itemCleanTitle = stripArabicDiacritics(item.title || "", { stripTatweel: true });
    assert(!(item.after_ziyarah !== undefined && /(?:وداع|قدوم)/.test(itemCleanTitle)), `ID ${id} (${item.title}): farewell/narrative arrival entry must not have after_ziyarah`);

    // 3b4. Reject contradictory anytime clause on occasion-bound titles in guide.performance
    assert(!(OCCASION_BOUND_TITLE_RE.test(itemCleanTitle) && perf.includes(CONTRADICTORY_ANYTIME_CLAUSE)), `ID ${id} (${item.title}): occasion-bound entry must not contain contradictory '${CONTRADICTORY_ANYTIME_CLAUSE}' in guide.performance`);

    // 3b5. Reject duplicate al-Fatiha instruction in arabic_text or guide.performance
    const cleanTextForFatiha = stripArabicDiacritics(text, { stripTatweel: true });
    assert(!(DUPLICATE_FATIHA_RE.test(cleanTextForFatiha) || DUPLICATE_FATIHA_RE.test(stripArabicDiacritics(perf, { stripTatweel: true }))), `ID ${id} (${item.title}): contains duplicate al-Fatiha instruction ('بعد الفاتحة سورة الفاتحة')`);

    // 3b6. Reject raw weekday prefix splices in guide.niyyah
    assert(!(WEEKLY_NIYYAH_RAW_WEEKDAY_RE.test(niyyah)), `ID ${id} (${item.title}): guide.niyyah contains raw weekday title splice (${JSON.stringify(niyyah)})`);

    // 3c. Flag reference_note entries whose arabic_text opens with direct supplication invocations
    if (item.entry_kind === "reference_note" && !AUDITED_REFERENCE_NOTE_SET.has(id)) {
      const cleanOpening = stripArabicDiacritics(text, { stripTatweel: true }).trim();
      assert(!(DIRECT_SUPPLICATION_OPENING_RE.test(cleanOpening)), `ID ${id} (${item.title}): reference_note opens with direct supplication invocation ('${cleanOpening.slice(0, 32)}') — should likely be entry_kind='practice'`);
    }

    if (item.entry_kind === "practice") {
      practiceCount++;

      // 3d. Wave 11 PR A2: Reject reference-note virtue phrasing on actionable practices
      assert(!(perf.includes("تُطالع الفضائل")), `ID ${id} (${item.title}): practice guide.performance must not contain reference-note phrasing 'تُطالع الفضائل'`);

      // 4. Reject stub-length practice texts
      assert(text.length >= MIN_PRACTICE_ARABIC_TEXT_LEN, `ID ${id} (${item.title}): practice arabic_text too short (${text.length} < ${MIN_PRACTICE_ARABIC_TEXT_LEN} chars)`);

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
      assert(!(item.requires_wudu !== true && !hasOptionalWuduOnly && GUIDE_MANDATORY_WUDU_OR_PRAYER_RE.test(perfWithoutQuotes)), `ID ${id} (${item.title}): guide.performance instructs wudu or ziyarah rak'ahs without optional phrasing while requires_wudu !== true`);
      const niyyahWithoutQuotes = niyyah.replace(/«[^»]*»/g, "");
      const niyyahHasOptionalWuduOnly = GUIDE_OPTIONAL_WUDU_RE.test(niyyahWithoutQuotes) && !ZIYARAH_RAKAH_PHRASE_RE.test(niyyahWithoutQuotes);
      assert(!(item.requires_wudu !== true && !niyyahHasOptionalWuduOnly && GUIDE_MANDATORY_WUDU_OR_PRAYER_RE.test(niyyahWithoutQuotes)), `ID ${id} (${item.title}): guide.niyyah instructs wudu without optional phrasing while requires_wudu !== true`);
      const afterZiyarah = typeof item.after_ziyarah === "string" ? item.after_ziyarah : "";
      assert(!(item.requires_wudu !== true && afterZiyarah && GUIDE_MANDATORY_WUDU_OR_PRAYER_RE.test(afterZiyarah.replace(/«[^»]*»/g, ""))), `ID ${id} (${item.title}): after_ziyarah prescribes ziyarah prayer/wudu while requires_wudu !== true`);

      // 5c. Reject ركعتي الزيارة on farewell (وداع) or narrative arrival (قدوم) titles
      const cleanTitle = stripArabicDiacritics(item.title || "", { stripTatweel: true });
      assert(!(/(?:وداع|قدوم)/.test(cleanTitle) && perf.includes("ركعتي الزيارة")), `ID ${id} (${item.title}): farewell/arrival entry must not prescribe 'ركعتي الزيارة' in guide.performance`);

      // 5d. Reject post-taslim supplication instruction when arabic_text lacks a supplication
      assert(!(POST_TASLIM_DUA_GUIDE_RE.test(perf) && !SUPPLICATION_BODY_MARKER_RE.test(cleanText)), `ID ${id} (${item.title}): guide.performance instructs post-taslim supplication but arabic_text lacks supplication text`);

      // 5e. Deterministic title-to-text topic alignment check for high-signal topics
      for (const guard of TITLE_TOPIC_GUARDS) {
        assert(!(guard.titleRe.test(cleanTitle) && !guard.bodyRe.test(cleanText)), `ID ${id} (${item.title}): title topic '${guard.label}' is not reflected in arabic_text`);
      }

      // 5f. Wave 11 PR A1: Every صلوات ركعتية entry must include explicit rak'ah structure keywords in arabic_text
      assert(!(item.type === "صلوات ركعتية" && !RAKAH_STRUCTURE_KEYWORD_RE.test(cleanText)), `ID ${id} (${item.title}): صلوات ركعتية entry must include explicit rak'ah structure keywords in arabic_text`);

      // 5g. Wave 18: Every active أعمال ومناسك practice entry must contain procedural ritual markers
      assert(!(item.type === "أعمال ومناسك" && item.canonical_id === undefined && !SEASONAL_AMAL_PROCEDURAL_RE.test(cleanText)), `ID ${id} (${item.title}): active أعمال ومناسك entry lacks procedural ritual markers in arabic_text`);

      // 5h. Wave 18: Generalized ziyarah rak'ah parity check against explicit multi-rak'ah counts in arabic_text
      if (item.type === "زيارات وإذن دخول ووداع") {
        const cleanPerf = stripArabicDiacritics(perf, { stripTatweel: true });
        const cleanAfter = stripArabicDiacritics(afterZiyarah, { stripTatweel: true });
        for (const spec of ZIYARAH_EXPLICIT_MULTI_RAKAH_SPECS) {
          if (spec.textRe.test(cleanText)) {
            assert(!(ZIYARAH_RAKAH_PHRASE_RE.test(cleanPerf) || !spec.guideRe.test(cleanPerf)), `ID ${id} (${item.title}): arabic_text prescribes '${spec.label}' but guide.performance does not match (${JSON.stringify(perf)})`);
            assert(!(cleanAfter && (ZIYARAH_RAKAH_PHRASE_RE.test(cleanAfter) || !spec.guideRe.test(cleanAfter))), `ID ${id} (${item.title}): arabic_text prescribes '${spec.label}' but after_ziyarah does not match (${JSON.stringify(afterZiyarah)})`);
          }
        }
      }
    }
  }

  // 6. Declarative per-ID regression table (Waves 8–18, remediated guides, fiqh locks & flagships)
  const ITEM_REGRESSION_RULES = [
    { ids: [76], field: "perf", mustMatch: [/ركعتين/], msg: "guide.performance must include the two-rak'ah prayer before the supplication" },
    { ids: [219], field: "perf", order: ["يغتسل", "ركعتين", "يقرأ"], msg: "guide.performance must place ghusl and two rak'ahs before reading the ziyarah" },
    { ids: [219], field: "az", mustNotMatch: [/ركعت(?:ي|ين)|صلاة/], msg: "after_ziyarah must not contradict pre-ziyarah prayer order with post-ziyarah prayer" },
    { ids: [412], minLen: 200, field: "perf", mustNotMatch: [/أعداد التكرار/], msg: "must be >= 200 chars and not reference unverified repetition counts" },
    { ids: [478], minLen: 200, msg: "arabic_text must be remediated beyond stub length (>= 200 chars)" },
    { ids: [505], field: "perf", mustInclude: ["وركعتان يوم الخميس", "وأربع ركعات يوم الجمعة"], msg: "guide.performance must match arabic_text weekday rak'ah counts (2 Thu, 4 Fri)" },
    { ids: AUDITED_PRACTICE_IDS, required: true, entryKind: "practice" },
    { ids: AUDITED_REFERENCE_NOTE_IDS, required: true, entryKind: "reference_note" },
    { ids: [543], required: true, entryKind: "practice", check: it => it.schedule_mode !== "excluded", msg: "valid practice must remain entry_kind='practice' without schedule_mode='excluded'" },
    { ids: [227, 234], check: it => it.after_ziyarah === undefined, msg: "farewell ziyarah entry must not have after_ziyarah" },
    { ids: [47], field: "az", mustInclude: ["الكاظم", "الرضا", "الجواد", "الهادي"], msg: "after_ziyarah must attribute all four Wednesday Imams (الكاظم، الرضا، الجواد، الهادي)" },
    { ids: WEEKLY_AFTER_ZIYARAH_IDS, field: "az", nonEmpty: true, mustNotMatch: [RAW_WEEKDAY_SPLICE_RE, /في\s+ختام[^،.]*:/], msg: "weekly after_ziyarah must be non-empty without raw weekday prefix or colon splice" },
    { ids: [381], field: "perf", mustInclude: ["صلاة", "الجواد"], mustExclude: ["في أي وقت دون تقيد بزمان محدد"], msg: "guide.performance must omit contradictory anytime clause and specify recitation after Imam al-Jawad ziyarah prayer" },
    { ids: [342], required: true, type: "آداب وأحكام", requiresWudu: false, field: "about", mustInclude: ["كفائي", "خمس تكبيرات", "ركوع"], check: it => (it.guide?.niyyah || "").includes("يُستحب الوضوء") && it.guide?.waking === undefined && !(it.guide?.closing || "").includes("سجدة الشكر"), msg: "Salat al-Mayyit fiqh & guide contract mismatch" },
    { ids: [40, 41, 42, 43, 44, 45, 46, 47, 48, 49], required: true, requiresWudu: true, mirrorIndexWudu: true },
    { ids: [42, 43], field: "perf", mustInclude: ["عليها السلام"], mustExclude: ["مقام المعصوم عليه السلام", "هديةً للمزور"], msg: "guide.performance must use feminine singular agreement for Lady Fatimah al-Zahra عليها السلام" },
    { ids: [46, 47], field: "perf", mustInclude: ["عليهم السلام"], mustExclude: ["مقام المعصوم عليه السلام", "هديةً للمزور"], msg: "guide.performance must use plural masculine agreement for multiple Imams عليهم السلام" },
    { ids: [300], required: true, requiresWudu: true, check: it => Boolean(it.after_ziyarah), msg: "must have requires_wudu === true and after_ziyarah matching sibling Imam Mahdi Ziyarat" },
    { ids: [372, 313], required: true, field: "niyyah", mustExclude: ["المشهد الشريف"], msg: "guide.niyyah must use dua phrasing without 'المشهد الشريف'" },
    { ids: [25], field: "perf", mustInclude: ["الفاتحة خمسين مرة", "التوحيد خمسين مرة"], msg: "guide.performance must specify 50x Surah al-Fatihah and 50x Surah al-Tawhid per rak'ah" },
    { ids: [687], required: true, requiresWudu: false, field: "perf", mustInclude: ["يُستحب الوضوء"], msg: "must have requires_wudu=false and optional wudu phrasing in guide.performance" },
    { ids: [702], required: true, entryKind: "practice", check: it => it.execution_window?.hijri_month === 10 && it.execution_window?.hijri_day === 1 && it.execution_window?.is_eve === false && it.execution_window?.start_anchor === "sunrise" && it.execution_window?.end_anchor === "sunset" && (it.citations || []).some(c => c.source_id === "iqbal_al_amal") && (it.citations || []).some(c => c.source_id === "misbah_al_mutahajjid"), msg: "must be an Eid al-Fitr daytime practice (10-1, sunrise->sunset) with iqbal_al_amal and misbah_al_mutahajjid citations" },
    { ids: [63], field: "clean", check: (_it, val) => (val.match(/يا وجيه(?:ا|ة) عند الله اشفع(?:ي)? لنا عند الله/g) || []).length >= 14, msg: "must include all 14 Masumeen intercession refrains" },
    { ids: [235], field: "clean", mustInclude: ["السلام على محمد رسول الله خاتم النبيين"], mustMatch: [/الغدير|غدير/], mustExclude: ["يا أمين الله في أرضه", "يا امين الله في ارضه"], msg: "must contain authentic Ghadir Ziyarah opening/testimony without substituted Amin Allah text" },
    { ids: [264], minLen: 5500, field: "clean", mustInclude: ["يا الله يا الله يا الله", "يا مجيب دعوة المضطرين"], msg: "must have canonical opening and full length >= 5500 chars" },
    { ids: [422], field: "clean", mustInclude: ["قل هو الله أحد", "ولم يكن له كفوا أحد"], msg: "must contain the complete text of Surah al-Tawhid" },
    { ids: [417], required: true, field: "clean", mustInclude: ["الحمد لله رب العالمين", "إياك نعبد وإياك نستعين", "الله لا إله إلا هو الحي القيوم", "لا إكراه في الدين", "الله ولي الذين آمنوا", "شهد الله أنه لا إله إلا هو", "إن الدين عند الله الإسلام", "قل اللهم مالك الملك", "تولج الليل في النهار"], msg: "missing required Quranic passage phrase in arabic_text" }
  ];

  const getFieldText = (item, field) =>
    field === "perf" ? (item.guide?.performance || "")
    : field === "niyyah" ? (item.guide?.niyyah || "")
    : field === "az" ? (item.after_ziyarah || "")
    : field === "about" ? (item.about || "")
    : field === "clean" ? stripArabicDiacritics(item.arabic_text || "", { stripTatweel: true })
    : (item.arabic_text || "").trim();

  for (const rule of ITEM_REGRESSION_RULES) {
    for (const id of rule.ids) {
      const item = fullById.get(id);
      if (!item) { if (rule.required) errors.push(`ID ${id}: missing from data/mafatih_full.json`); continue; }
      if (rule.entryKind && item.entry_kind !== rule.entryKind) errors.push(`ID ${id}: expected entry_kind=${JSON.stringify(rule.entryKind)} (got ${JSON.stringify(item.entry_kind)})`);
      if (rule.type && item.type !== rule.type) errors.push(`ID ${id}: expected type=${JSON.stringify(rule.type)} (got ${JSON.stringify(item.type)})`);
      if (rule.requiresWudu !== undefined && item.requires_wudu !== rule.requiresWudu) errors.push(`ID ${id}: expected requires_wudu=${rule.requiresWudu} (got ${JSON.stringify(item.requires_wudu)})`);
      if (rule.mirrorIndexWudu && indexById.get(id) && indexById.get(id).requires_wudu !== rule.requiresWudu) errors.push(`ID ${id}: mafatih_index.json must mirror requires_wudu === ${rule.requiresWudu}`);
      if (rule.minLen && (item.arabic_text || "").trim().length < rule.minLen) errors.push(`ID ${id}: ${rule.msg || `arabic_text shorter than ${rule.minLen}`}`);
      const val = getFieldText(item, rule.field);
      if (rule.nonEmpty && !val) errors.push(`ID ${id}: ${rule.msg}`);
      for (const s of rule.mustInclude || []) if (!val.includes(s)) errors.push(`ID ${id}: ${rule.msg} (missing ${JSON.stringify(s)})`);
      for (const s of rule.mustExclude || []) if (val.includes(s)) errors.push(`ID ${id}: ${rule.msg} (forbidden ${JSON.stringify(s)})`);
      for (const re of rule.mustMatch || []) if (!re.test(val)) errors.push(`ID ${id}: ${rule.msg}`);
      for (const re of rule.mustNotMatch || []) if (re.test(val)) errors.push(`ID ${id}: ${rule.msg}`);
      if (rule.order) {
        let prev = -1;
        for (const token of rule.order) {
          const pos = val.indexOf(token);
          if (pos === -1 || pos <= prev) { errors.push(`ID ${id}: ${rule.msg}`); break; }
          prev = pos;
        }
      }
      if (rule.check && !rule.check(item, val)) errors.push(`ID ${id}: ${rule.msg}`);
    }
  }

  for (const [tId, expectedType] of [
    [19, "أعمال ومناسك"], [247, "صلوات ركعتية"], [248, "أعمال ومناسك"],
    [300, "زيارات وإذن دخول ووداع"], [305, "زيارات وإذن دخول ووداع"],
    [313, "أدعية"], [372, "أدعية"], [463, "أدعية"], [479, "استخارة وتفاؤل"]
  ]) {
    const fItem = fullById.get(tId);
    const iItem = indexById.get(tId);
    if (!fItem || fItem.type !== expectedType) errors.push(`ID ${tId}: expected type=${JSON.stringify(expectedType)} in mafatih_full.json (got ${JSON.stringify(fItem?.type)})`);
    if (!iItem || iItem.type !== expectedType) errors.push(`ID ${tId}: expected type=${JSON.stringify(expectedType)} in mafatih_index.json (got ${JSON.stringify(iItem?.type)})`);
  }

  // 6b. Unified restored flagship & canonical wave checks (Waves 11, 13B–18)
  for (const [strictEditorial, checks] of [[false, WAVE11_FLAGSHIP_CHECKS], [true, STRICT_RESTORED_CHECKS]]) {
    for (const [id, minLen, opening, closing] of checks) {
      const item = fullById.get(id);
      if (!item) { errors.push(`ID ${id}: missing restored canonical entry`); continue; }
      const rawText = (item.arabic_text || "").trim();
      const cleanText = stripArabicDiacritics(rawText, { stripTatweel: true });
      if (rawText.length < minLen) errors.push(`ID ${id} (${item.title}): restored text too short (${rawText.length} < ${minLen} chars)`);
      if (!cleanText.includes(opening)) errors.push(`ID ${id} (${item.title}): missing canonical opening '${opening}'`);
      if (closing && !cleanText.includes(closing)) errors.push(`ID ${id} (${item.title}): missing canonical closing '${closing}'`);
      if (NUMBERED_SUMMARY_LIST_RE.test(rawText)) errors.push(`ID ${id} (${item.title}): restored entry must not contain numbered summary outline`);
      if (BIMA_YASHA_PLACEHOLDER_RE.test(cleanText)) errors.push(`ID ${id} (${item.title}): restored entry must not contain 'بما يشاء'/'بما يحب' placeholder`);
      if (strictEditorial) {
        if (rawText.includes("،") && rawText.includes(".") && /[\u064E\u064F\u0650]\u0651/.test(rawText)) errors.push(`ID ${id} (${item.title}): restored entry must not carry editorial fingerprint`);
        if (EDITORIAL_TITLE_LINE_RE.test(cleanText)) errors.push(`ID ${id} (${item.title}): restored entry must not prepend an editorial title line`);
        if (EDITORIAL_BOOK_SELF_REF_RE.test(cleanText)) errors.push(`ID ${id} (${item.title}): restored entry must not self-reference 'مفاتيح الجنان' or 'الباقيات الصالحات'`);
        if (BULLETED_OUTLINE_RE.test(rawText)) errors.push(`ID ${id} (${item.title}): restored entry must not contain bulleted summary outline`);
      }
    }
  }

  // 6c. Anthology ID 77 verbatim parity with all 15 Whispered Prayers (IDs 78–92) in order
  const item77 = fullById.get(77);
  if (item77) {
    const text77 = (item77.arabic_text || "").trim();
    let lastPos = -1;
    for (let munajatId = 78; munajatId <= 92; munajatId++) {
      const mItem = fullById.get(munajatId);
      if (!mItem) { errors.push(`ID ${munajatId}: missing Whispered Prayer required for Anthology ID 77 parity`); continue; }
      const mText = (mItem.arabic_text || "").trim();
      const idx = text77.indexOf(mText, Math.max(0, lastPos));
      if (idx === -1) errors.push(`ID 77 (المناجاة الخمس عشرة): does not embed Whispered Prayer ID ${munajatId} (${mItem.title}) verbatim in order`);
      else lastPos = idx + mText.length;
    }
  }

  // 6d. Zero-tolerance monotonic ratchets across all practice entries
  const ratchets = {
    editorialFingerprint: { count: 0, max: 0, label: "Editorial-fingerprint practice" },
    shaddaBeforeVowel: { count: 0, max: 0, label: "Shadda-before-vowel editorial wrapper practice" },
    numberedSummary: { count: 0, max: 0, label: "Numbered-summary practice" },
    bulletedOutline: { count: 0, max: 0, label: "Bulleted-outline practice" },
    proseOnly: { count: 0, max: 0, label: "Prose-only summary practice" },
    bimaYasha: { count: 0, max: 0, label: "'بما يشاء'/'بما يحب' placeholder practice" }
  };
  for (const item of full) {
    if (item.entry_kind !== "practice") continue;
    const t = typeof item.arabic_text === "string" ? item.arabic_text : "";
    const cleanT = stripArabicDiacritics(t.trim(), { stripTatweel: true });
    const isActive = item.canonical_id === undefined;
    if (isActive) {
      if (EDITORIAL_TITLE_LINE_RE.test(cleanT)) errors.push(`ID ${item.id} (${item.title}): active practice arabic_text must not prepend an editorial title line`);
      if (EDITORIAL_BOOK_SELF_REF_RE.test(cleanT)) errors.push(`ID ${item.id} (${item.title}): active practice arabic_text must not self-reference 'مفاتيح الجنان' or 'الباقيات الصالحات'`);
      if (!VERIFIED_CANONICAL_FINGERPRINT_EXEMPT_IDS.has(item.id) && t.includes("،") && t.includes(".") && /[\u064E\u064F\u0650]\u0651/.test(t)) ratchets.editorialFingerprint.count++;
      if (t.includes("،") && t.includes(".") && /\u0651[\u064E\u064F\u0650]/.test(t) && (EDITORIAL_TITLE_LINE_RE.test(cleanT) || EDITORIAL_BOOK_SELF_REF_RE.test(cleanT))) ratchets.shaddaBeforeVowel.count++;
      if (t.trim().length > 0) {
        const diacCount = (t.match(/[\u064B-\u0652]/g) || []).length;
        if (diacCount / t.length < PROSE_ONLY_DIACRITIC_RATIO_THRESHOLD) {
          ratchets.proseOnly.count++;
          errors.push(`ID ${item.id} (${item.title}): active practice arabic_text appears to be an unvocalized prose-only summary (${diacCount}/${t.length} diacritics)`);
        }
      }
    }
    if (NUMBERED_SUMMARY_LIST_RE.test(t)) ratchets.numberedSummary.count++;
    if (BULLETED_OUTLINE_RE.test(t)) {
      ratchets.bulletedOutline.count++;
      errors.push(`ID ${item.id} (${item.title}): practice arabic_text must not contain bulleted summary outline`);
    }
    if (BIMA_YASHA_PLACEHOLDER_RE.test(cleanT)) {
      ratchets.bimaYasha.count++;
      errors.push(`ID ${item.id} (${item.title}): practice arabic_text must not contain 'بما يشاء', 'بما يحب', or 'بما يتيسر من' placeholder`);
    }
  }
  for (const r of Object.values(ratchets)) {
    if (r.count > r.max) errors.push(`${r.label} count regressed (${r.count} > ${r.max})`);
  }

  // 7. Verify Salat al-Watirah seated posture & lazy station guides contract
  const STANDING_PHRASE_RE = /الوقوف|واقفاً|القيام/;
  assert(!(typeof WorshipSchedule.buildPrayerSteps2Rak !== "undefined" || typeof WorshipSchedule.buildPrayerSteps4Rak !== "undefined"), "worship-engine.js must not export buildPrayerSteps2Rak or buildPrayerSteps4Rak after extraction to pages/times-interactions.js");
  const seatedSteps = WorshipStationGuides.buildPrayerSteps2Rak("ما تيسر من القرآن", "سورة التوحيد", true, true);
  for (const step of seatedSteps) {
    assert(!(STANDING_PHRASE_RE.test(step.text || "")), `Salat al-Watirah seated step '${step.title}' must not contain standing phrases (${step.text})`);
  }
  const standingSteps = WorshipStationGuides.buildPrayerSteps2Rak("سورة الكافرون", "سورة التوحيد", true);
  assert(!(!STANDING_PHRASE_RE.test(standingSteps[0]?.text || "")), "buildPrayerSteps2Rak default (seated=false) must preserve standing posture");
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
    now: baseDate,
    showShuruq: true
  });
  assert(coreStations.length === 17, `buildCoreWorshipStations(showShuruq:true) expected 17 stations, got ${coreStations.length}`);
  assert(!coreStations.some(s => s.id === "fajr"), "buildCoreWorshipStations must omit standalone fajr station (covered by subh)");
  const fastingOblig = WorshipSchedule.buildFastingStations(mockPt, { year: 1447, month: 9, day: 10 }, 2, 30);
  const fastingRec = WorshipSchedule.buildFastingStations(mockPt, { year: 1447, month: 7, day: 13 }, 1, 30);
  for (const st of [...coreStations, ...fastingOblig, ...fastingRec]) {
    assert(!(st.steps !== undefined || st.desc !== undefined), `Station '${st.id}' in worship-engine.js must omit inline steps and desc`);
    assert(!(!Number.isInteger(st.stepCount) || st.stepCount <= 0), `Station '${st.id}' in worship-engine.js must declare positive integer stepCount`);
    const guide = WorshipStationGuides.getStationGuide(st);
    assert(!(!guide || typeof guide.desc !== "string" || !guide.desc.trim()), `getStationGuide('${st.id}') must return a non-empty desc`);
    assert(!(!guide || !Array.isArray(guide.steps) || guide.steps.length !== st.stepCount), `Station '${st.id}' stepCount (${st.stepCount}) must equal guide.steps.length (${guide?.steps?.length})`);
  }
  const imsakObligGuide = WorshipStationGuides.getStationGuide(fastingOblig.find(s => s.id === "imsak"));
  assert(!(!imsakObligGuide?.desc?.includes("شهر رمضان") || !imsakObligGuide?.steps?.[0]?.text?.includes("صيام شهر رمضان")), "Obligatory fasting imsak guide must include Ramadan reason and obligatory niyyah");
  const watiraStation = coreStations.find(s => s.id === "watira");
  const watiraGuide = watiraStation ? WorshipStationGuides.getStationGuide(watiraStation) : null;
  if (!watiraStation || !Array.isArray(watiraGuide?.steps) || watiraGuide.steps.length < 3) {
    errors.push("pages/times-interactions.js must provide watira station seated steps");
  } else {
    for (const step of watiraGuide.steps) {
      assert(!(STANDING_PHRASE_RE.test(step.text || "")), `watira station step '${step.title}' must omit standing phrases`);
    }
  }

  return validatorResult(
    "ritual-guides",
    errors,
    `${REQUIRED_WUDU_PRACTICE_IDS.length} rak'ah wudu flags, 0 meta-template guides, Salat al-Watirah seated posture, and ${practiceCount} non-stub practice entries verified`
  );
}

// --- Arabic Orthography & Copy Hygiene ---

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

function hasUnbalancedDelimiters(str, open, close) {
  let depth = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === open) depth++;
    else if (str[i] === close && --depth < 0) return true;
  }
  return depth !== 0;
}
const hasUnbalancedParentheses = str => hasUnbalancedDelimiters(str, "(", ")");
const hasUnbalancedGuillemets = str => hasUnbalancedDelimiters(str, "«", "»");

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

    if (clean.indexOf("آ") > 0 && !ALLOWED_MID_WORD_MADDA.has(clean)) errors.push(`${location}: contains non-allowlisted mid-word Alif Madda '${tok}'`);
    for (const r of TOKEN_REGEX_RULES) {
      if (r.strict && !strictNonSurah) continue;
      if (r.re.test(r.target === "clean" ? clean : tok) && (!r.guard || r.guard(tok, clean))) errors.push(`${location}: ${typeof r.msg === "function" ? r.msg(tok) : `${r.msg} '${tok}'`}`);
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
        if (!(!pre && DEFINITE_ARTICLE_FATHA_RE.test("ا" + vowel + rest) && !DEFINITE_ARTICLE_FATHA_BYPASS_DENYLIST.has(stemClean))) errors.push(`${location}: contains omitted hamzat al-qat' on fatha bare alif '${tok}'`);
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
      if (!isWaslForm && !ALLOWED_DEFINITE_WASL_NOUNS.has(defStem)) errors.push(`${location}: contains omitted hamzat al-qat' / madda after definite article ال in '${tok}'`);
    }
    if (IMPERATIVE_HAMZA_IRHAM_TYPO_RE.test(tok) && !/أ[\u064B-\u065F]*ر\u0652?ح[\u064B-\u065F]*م\u064E/.test(tok)) {
      const idxTok = text.indexOf(tok);
      const afterTok = idxTok >= 0 ? stripArabicDiacritics(text.slice(idxTok + tok.length, idxTok + tok.length + 20)).trim() : "";
      if (!afterTok.startsWith("الراحمين")) errors.push(`${location}: contains imperative hamza typo '${tok}' (expected ارْحَمْ / وَارْحَمْ)`);
    }
  }
}

function checkQuranicSurahIntegrity(id, text, errors) {
  const location = `data/mafatih_full.json ID ${id}.arabic_text`;
  const trimmed = text.trim();
  const firstLine = trimmed.split(/\r?\n/)[0].trim();
  if (stripArabicDiacritics(firstLine) !== "بسم الله الرحمن الرحيم") errors.push(`${location}: Quranic Surah must open with Basmalah (got '${firstLine.slice(0, 40)}')`);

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
      if (!trimmed.endsWith(`﴿${expectedCount}﴾`)) errors.push(`${location}: Quranic Surah must end with ﴿${expectedCount}﴾`);
    }
  }

  if (trimmed.includes("۝")) errors.push(`${location}: Quranic Surah contains legacy unnumbered verse marker '۝' (expected ﴿N﴾)`);

  const muqMatch = trimmed.match(QURANIC_CORRUPTED_MUQATTAAT_RE);
  if (muqMatch) errors.push(`${location}: Quranic Surah contains corrupted Muqatta'at '${muqMatch[0]}'`);

  const strippedMatch = trimmed.match(QURANIC_STRIPPED_HAMZA_OR_MADDA_RE);
  if (strippedMatch) errors.push(`${location}: Quranic Surah contains stripped hamza or missing madda '${strippedMatch[0].trim()}'`);
}

function checkCompletePracticeArabicText(id, text, errors) {
  const location = `data/mafatih_full.json ID ${id}.arabic_text`;

  // 1. Truncation markers
  const truncMatch = text.match(TRUNCATION_MARKER_RE);
  if (truncMatch) errors.push(`${location}: contains truncation marker '${truncMatch[0].trim()}'`);

  // 1b. Dangling recitation prompt endings
  const trimmedText = text.trim();
  const danglingMatch = trimmedText.match(DANGLING_PROMPT_ENDING_RE);
  if (danglingMatch) errors.push(`${location}: ends with dangling recitation prompt '${danglingMatch[0].trim()}'`);

  // 1c. Broken Persian-stripping remnants
  const remnantMatch = text.match(PERSIAN_STRIPPING_REMNANT_RE);
  if (remnantMatch) errors.push(`${location}: contains broken Persian-stripping fragment '${remnantMatch[0].replace(/\n/g, "\\n")}'`);

  // 1d. Canonical long-form minimum-length baseline
  const minLen = CANONICAL_MIN_TEXT_LENGTH.get(id);
  if (minLen !== undefined && trimmedText.length < minLen) errors.push(`${location}: canonical text truncated (${trimmedText.length} < ${minLen} chars)`);

  // 2. Split final hamzas
  const hamzaMatch = text.match(SPLIT_FINAL_HAMZA_RE);
  if (hamzaMatch) errors.push(`${location}: contains split final hamza '${hamzaMatch[0]}'`);

  // 3. Token-level fused negation (و)?لا and fused الله checks
  for (const rawTok of text.split(/[\s«»"'()\[\]{}،.؛:؟!*\-–—]+/)) {
    if (!rawTok) continue;
    const tok = rawTok.replace(EDGE_PUNCT_RE, "");
    if (!tok) continue;
    const clean = stripArabicDiacritics(tok);

    if (/^و?لا.+/.test(clean) && !VALID_LA_PREFIX_WORDS.has(clean)) errors.push(`${location}: contains unallowlisted fused negation token '${tok}'`);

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
  if (charMatch) errors.push(`${location}: contains Persian/Urdu character '${charMatch[0]}' (U+${charMatch[0].codePointAt(0).toString(16).toUpperCase()})`);
  if (!options.skipPersianWords) {
    const wordMatch = text.match(PERSIAN_WORD_RE);
    if (wordMatch) errors.push(`${location}: contains Persian term '${wordMatch[0]}'`);
    for (const token of BROKEN_PHRASING_TOKENS) {
      if (text.includes(token)) errors.push(`${location}: contains broken phrasing token '${token}'`);
    }
    const doublePrepMatch = text.match(DOUBLE_PREPOSITION_GUILLEMET_RE);
    if (doublePrepMatch) errors.push(`${location}: contains double-preposition guillemet splice '${doublePrepMatch[0].trim()}'`);
    const verbGenderMatch = text.match(MASC_VERB_FEMININE_TITLE_RE);
    if (verbGenderMatch) errors.push(`${location}: contains masculine verb before feminine/plural title '${verbGenderMatch[0].trim()}' (use تُؤدّى)`);
    const splicedNiyyahMatch = text.match(SPLICED_NIYYAH_GUILLEMET_RE);
    if (splicedNiyyahMatch) errors.push(`${location}: contains spliced title guillemet in niyyah '${splicedNiyyahMatch[0].trim()}'`);
  }
  for (const token of EDITORIAL_TOKENS) {
    if (text.includes(token)) errors.push(`${location}: contains raw editorial markup '${token}'`);
  }
  if (!options.skipEasternDigits) {
    const digitMatch = text.match(EASTERN_ARABIC_DIGIT_RE);
    if (digitMatch) errors.push(`${location}: contains Eastern Arabic/Persian digit '${digitMatch[0]}' (use Western 0-9)`);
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
  const citations = datasets?.citations ?? loadCoreDatasets().citations;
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

  return validatorResult(
    "orthography",
    errors,
    `${full.length} devotional records, 5 runtime JSON groups (including data/details/chunk_*.json citations), ${HTML_PAGES.length} HTML pages, and ${jsFiles.length} JS modules clean of Persian/editorial/placeholder/orthography defects`
  );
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
  "صلاة": new Set(["تعلم", "الأدعية المأثورة", "أدعية الحوائج والفرج", "خواص السور والآيات", "الصلوات اليومية", "أعمال ومناسك"]),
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
  ["إبطال السحر", 2],
  ["وقت السحر", 8]
];

const ALLOWED_PRAYER_TRIGGER_TYPES = new Set(["صلاة", "تعقيبات", "صلوات ركعتية", "تسبيحات وتهليلات واستغفار", "زيارات وإذن دخول ووداع"]);
const SURAH_KISA_TITLE_RE = /^(?:سورة|(?:ذكر\s+خمس\s+|خمس\s+)?آيات\s+(?:من\s+)?الاسم\s+الأعظم|(?:فضيلة|خواص)\s+(?:قراءة\s+)?(?:سورة|سورتي|سور|بعض آيات|آية الكرسي))/;

export function validateShelfConsistency(datasets) {
  const { errors, assert, jsonEq } = createAssert();
  const { full, index } = datasets ?? loadCoreDatasets();
  const homeIndex = datasets?.homeIndex ?? readJson("data/mafatih_home_index.json");

  const indexById = new Map(index.map(it => [it.id, it]));
  const homeById = new Map(homeIndex.map(it => [it.id, it]));

  const discoverable = full.filter(isDiscoverableEntry);
  assert(discoverable.length === 690, `Expected 690 discoverable entries, got ${discoverable.length}`);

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
    const prayerTriggers = it.execution_window?.prayer_triggers;
    if (Array.isArray(prayerTriggers) && prayerTriggers.length > 0) {
      assert(ALLOWED_PRAYER_TRIGGER_TYPES.has(it.type), `ID ${it.id}: non-empty prayer_triggers must use a prayer/taqibat type, got ${JSON.stringify(it.type)}`);
    }
    if (cat === "تعلم" && /(?:صلاة|الصلاة|تعقيب|سجدة الشكر|سجود الشكر|الوضوء|وضوء)/.test(it.title || "")) {
      assert(it.type === "صلاة", `ID ${it.id}: تعلم entry mentioning prayer/taqib/sujud-al-shukr/wudu must use type="صلاة", got ${JSON.stringify(it.type)}`);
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
      assert(!tagSet.has("دفع السحر"), `ID ${it.id}: redundant sorcery synonym tag "دفع السحر" is forbidden (keep only canonical "إبطال السحر")`);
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
      jsonEq(idx.tags, it.tags, `ID ${it.id}: tags mismatch in mafatih_index.json`);
    }
  }

  // All 14 canonical shelves non-empty and 14 distinct types preserved for #searchActsTotal
  for (const shelf of CANONICAL_SHELF_ORDER) {
    assert((shelfCounts.get(shelf) || 0) > 0, `Canonical shelf ${JSON.stringify(shelf)} has 0 discoverable entries`);
  }
  assert(distinctTypes.size === 14, `Expected 14 distinct discoverable item.type values for #searchActsTotal, got ${distinctTypes.size}`);

  // Semantic shelf purity & reclassified entry guards
  assert(khawasItems.length === 27, `Expected exactly 27 pure Surah/Ayah entries in خواص السور والآيات, got ${khawasItems.length}`);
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
    [445, "صلاة", "أعمال ومناسك"],
    [336, "أدعية", "آداب وأدعية الموت"]
  ];
  for (const [id, expType, expCat] of expectedReclassifiedEntries) {
    const e = allFullById.get(id);
    assert(Boolean(e) && e.type === expType && e.category === expCat, `ID ${id}: expected type=${JSON.stringify(expType)} and category=${JSON.stringify(expCat)}, got type=${JSON.stringify(e?.type)} category=${JSON.stringify(e?.category)}`);
  }

  // Unreviewed practice entries must not land in تعلم (only 5 reviewed educational/etiquette guides allowed)
  const REVIEWED_TAALUM_PRACTICE_IDS = new Set([405, 406, 407, 444, 684]);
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
    [573, "تعقيبات", "التعقيبات والأذكار"],
    [365, "صلاة", "الأدعية المأثورة"],
    [427, "صلاة", "خواص السور والآيات"],
    [289, "صلاة", "تعلم"],
    [104, "تعقيبات", "التعقيبات والأذكار"],
    [150, "تعقيبات", "التعقيبات والأذكار"]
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
  assert(taharaTagIds.length === 0, `Expected الطهارة tag only on standalone purity entries (got ${JSON.stringify(taharaTagIds)})`);
  const expectedSorceryIds = [543, 544];
  assert(sorceryTagIds.length === expectedSorceryIds.length && expectedSorceryIds.every(id => sorceryTagIds.includes(id)), `Expected sorcery tags on ${JSON.stringify(expectedSorceryIds)}, got ${JSON.stringify(sorceryTagIds)}`);
  const saharOverlap = sorceryTagIds.filter(id => predawnTagIds.includes(id));
  assert(saharOverlap.length === 0, `Sorcery and pre-dawn tags must be disjoint, found overlap: ${JSON.stringify(saharOverlap)}`);

  // Declarative per-ID tag & metadata regression table (Safar, Imam attributions, bleed guards, PR #608, Round 31, Round 49)
  const fullById = new Map(discoverable.map(it => [it.id, it]));
  const tagRuleSources = { full: fullById, allFull: allFullById, index: indexById };
  const TAG_REGRESSION_RULES = [
    // Round 49: separated Ramadan Sahar / Night Prayer, funeral-scoped الجنازة, and 5 occasion Imam tags
    { ids: [140, 141, 142, 144, 145], mustInclude: ["أسحار رمضان", "وقت السحر"], mustExclude: ["صلاة الليل", "التهجد"], ctx: "Ramadan Sahar separation" },
    { ids: [331, 332, 333, 336], mustExclude: ["الجنازة"], ctx: "non-funeral death entry" },
    { ids: [338, 339, 340, 341, 342, 343, 344, 346, 347, 348, 350, 471], mustInclude: ["الجنازة"], ctx: "explicit funeral/burial entry" },
    { ids: [192], mustInclude: ["أمير المؤمنين"], ctx: "Eid al-Ghadir occasion Imam" },
    { ids: [196, 198], mustInclude: ["الإمام الحسين"], ctx: "Ashura/Arbaeen occasion Imam" },
    { ids: [115, 116], mustInclude: ["النبي محمد"], ctx: "Mab'ath occasion Imam" },
    // Witr, istikharah, study (allFull)
    { ids: [364], source: "allFull", mustInclude: ["صلاة الليل", "وقت السحر"], mustExclude: ["التهجد"], ctx: "دعاء صلاة وتر" },
    { ids: [477, 478, 643], source: "allFull", mustInclude: ["الاستخارة"] },
    { ids: [676], source: "allFull", mustInclude: ["الفهم"], mustExclude: ["الدراسة"], ctx: "دعاء قبل المطالعة" },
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
    { ids: [78], mustInclude: ["الاستغفار"], mustExclude: ["التوبة"], ctx: "مناجاة التائبين" },
    { ids: [652], mustInclude: ["قضاء الحوائج", "الفرج"], ctx: "مناجاة طلب الحوائج" },
    { ids: [72, 607, 618, 639, 669, 694], mustInclude: ["التحصين", "الحفظ", "الأمان"], ctx: "للـ protection entry" },
    { ids: [428], mustInclude: ["الشفاء", "المرض"], mustExclude: ["العافية"], ctx: "للعافية" },
    { ids: [577, 578], mustInclude: ["الرزق"], mustExclude: ["البركة"], ctx: "للرزق" },
    { ids: [692], mustInclude: ["الهم والغم", "الفرج"], ctx: "للفرج" },
    // 10. Ma'sum attribution & non-Ma'sum exclusion
    { ids: [70, 221], mustInclude: ["النبي محمد"] },
    { ids: [237], mustInclude: ["أمير المؤمنين", "النبي محمد"], ctx: "اتحاد النبي وعلي" },
    { ids: [602], mustInclude: ["الإمام الحسن", "الإمام الحسين", "النبي محمد"], ctx: "تعويذ رسول الله للحسنين" },
    { ids: [222, 294], forbidTagSet: IMAM_TAG_SET, forbidLabel: "any Ma'sum tag", ctx: "non-Ma'sum ziyarah" },
    // 11. PR #608 & 12. Round 31 false-positive guards, derived calendar tags & metadata locks
    { ids: [331, 332, 333], mustExclude: ["الهم والغم", "الفرج"] },
    { ids: [212], mustInclude: ["السفر", "الحفظ"], ctx: "آداب السفر" },
    { ids: [290], mustExclude: ["السفر", "الحفظ"], ctx: "سفر الإمام الرضا" },
    { ids: [561], mustInclude: ["قبل النوم"], ctx: "bedtime dua" },
    { ids: [562], mustExclude: ["قبل النوم"], ctx: "night-waking dua (not bedtime)" },
    { ids: [38, 120, 148, 189, 314, 434], mustInclude: ["الصلاة على النبي"], ctx: "Prophet salawat" },
    { ids: [251, 273, 275, 276, 303, 315, 316, 317, 318, 319, 320, 321, 322, 323, 324, 325, 326], mustExclude: ["الصلاة على النبي"], ctx: "Imam salawat/ziyarah" },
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
    { ids: [70, 226, 343, 478, 671], source: "allFull", entryKind: "reference_note" },
    { ids: [342, 422], source: "allFull", entryKind: "practice" },
    { ids: [422], source: "allFull", type: "صلاة", category: "خواص السور والآيات", recurrence: "daily" },
    { ids: [211], source: "allFull", type: "أعمال ومناسك", category: "أعمال ومناسك" },
    { ids: [677], source: "allFull", category: "أدعية الحوائج والفرج", ctx: "excluded canonical #661 parity" },
    { ids: [236, 238, 311], mustExclude: ["المدينة المنورة"] },
    { ids: [46], mustInclude: ["البقيع", "المدينة المنورة"], maxTags: MAX_TAGS },
    { ids: [47], mustInclude: ["سامراء"], maxTags: MAX_TAGS },
    { ids: [703], source: "index", mustExclude: ["الصلاة"] },
    { ids: [484, 650], source: "index", mustInclude: ["الهم والغم", "الفرج"] },
    // Round 39: tagger fixes, Ramadan fasting precision, #538 etiquette exclusion, #345 reference_note
    { ids: [358], mustInclude: ["الشفاء", "المرض"], mustExclude: ["العافية"], ctx: "تعويذة لكل داء" },
    { ids: [420, 466, 429], mustInclude: ["التسبيح"], ctx: "definite التهليل/الحوقلة" },
    { ids: [464, 592, 605, 692], mustInclude: ["دفع البلاء"], ctx: "calamity roots" },
    { ids: [363, 416, 657], mustInclude: ["الاستغفار"], mustExclude: ["التوبة"], ctx: "forgiveness roots" },
    { ids: [129], mustInclude: ["الصيام"], ctx: "Ramadan virtue" },
    { ids: [148, 260, 387, 388, 389], mustExclude: ["الصيام"], ctx: "non-fasting Ramadan entries" },
    { ids: [538], mustExclude: ["الأخلاق والآداب"], ctx: "knee-pain dua in آداب الآلام والأسقام" },
    { ids: [345], source: "allFull", entryKind: "reference_note", ctx: "burial jurisprudence note" },
    // Round 40: devotional tagger precision (#338, #680) & recall (#361, #658, #467, #575, #684, #9, #404, #441)
    { ids: [338], mustExclude: ["الهم والغم", "الفرج", "دفع البلاء"], ctx: "آداب المحتضر وتلقينه كلمات الفرج" },
    { ids: [680], mustExclude: ["الهم والغم", "الفرج", "دفع البلاء"], ctx: "دعاء عند رؤية أهل البلاء" },
    { ids: [361], mustInclude: ["دفع البلاء", "الهم والغم"], ctx: "دعاء المهموم والمبتلى" },
    { ids: [658], mustInclude: ["التحصين", "الحفظ", "الأمان"], ctx: "دعاء لدفع شر إبليس" },
    { ids: [467], mustInclude: ["الرزق", "الفهم", "الاستغفار"], mustExclude: ["التعقيبات", "البركة", "الدراسة", "التوبة"], maxTags: 6, ctx: "4 tag slots freed on #467" },
    { ids: [575], mustExclude: ["الرزق", "البركة"], maxTags: MAX_TAGS, ctx: "حفظ النفس والأهل والمال protection dua (not sustenance)" },
    { ids: [684], mustInclude: ["الذرية"], ctx: "آداب الختان" },
    { ids: [8, 9, 404, 425, 426, 441, 446], mustInclude: ["الصباح والمساء"], ctx: "صلاة الصبح / طلوع الشمس / طلوع الفجر / غروب الشمس" },
    // Round 41: devotional tagger precision (positional prayer clauses, تعلم ethics) & recall (#390, #220, #282, #95, #410, #373, #434)
    { ids: [4, 5, 6, 7, 8, 132, 133, 150, 264, 305, 381, 415, 416, 417, 426, 430, 431, 434, 552, 561, 573], mustExclude: ["الصلاة"], ctx: "positional prayer clause guard" },
    { ids: [390], category: "الأدعية المأثورة", type: "أدعية", mustInclude: ["النبي محمد", "أمير المؤمنين", "فاطمة الزهراء", "الإمام الحسن", "الإمام الحسين", "الدعاء"], mustExclude: ["القرآن", "السور والآيات"], maxTags: MAX_TAGS, ctx: "حديث الكساء الشريف" },
    { ids: [373], category: "أعمال ومناسك", type: "أعمال ومناسك", maxTags: MAX_TAGS, ctx: "خطبة يوم عيد الفطر" },
    { ids: [220], mustInclude: ["الإمام الحسن", "الإمام السجاد", "الإمام الباقر", "الإمام الصادق", "البقيع", "المدينة المنورة"], maxTags: MAX_TAGS, ctx: "زيارة أئمة البقيع" },
    { ids: [282], mustInclude: ["الإمام المهدي", "الزيارة"], maxTags: MAX_TAGS, ctx: "فضيلة النواب الأربعة" },
    { ids: [95, 467], mustInclude: ["التسبيح"], maxTags: MAX_TAGS, ctx: "تسبيحات وتهليلات واستغفار type" },
    { ids: [410], mustInclude: ["الصباح والمساء"], maxTags: MAX_TAGS, ctx: "بين الطلوعين" },
    { ids: [212, 213, 379, 406, 407, 409, 411, 444], mustInclude: ["الأخلاق والآداب"], ctx: "genuine تعلم etiquette entries" },
    { ids: [129, 289, 290, 340, 346, 347, 405, 412, 425, 683, 684], mustExclude: ["الأخلاق والآداب"], ctx: "non-etiquette & ritual-procedure entries" },
    // Round 48: composite بين الطلوعين bleed exclusion (preserving #404 and #410)
    { ids: [403, 405, 406, 407, 408, 409, 411, 412], mustExclude: ["الصباح والمساء"], ctx: "composite بين الطلوعين chapter bleed" },
    // v116: shelf scoping (التعقيبات, الاستخارة/التفاؤل), sorcery scoping (#614), topical الزيارة outside الزيارات
    { ids: [95, 147, 184, 188, 351, 413, 466, 467, 675, 703], mustExclude: ["التعقيبات"], ctx: "non-taqib تسبيحات entries" },
    { ids: [479, 480, 686, 687, 688], mustInclude: ["الاستخارة"], mustExclude: ["التفاؤل"], ctx: "Istikhara-only entries" },
    { ids: [685], mustInclude: ["التفاؤل"], mustExclude: ["الاستخارة"], ctx: "Tafa'ul-only entry" },
    { ids: [342], mustExclude: ["الهم والغم", "الفرج"], ctx: "funeral entry بلا ركوع distress homograph guard" },
    { ids: [614], mustExclude: ["إبطال السحر"], ctx: "body-only sorcery bleed guard" },
    { ids: [213, 228, 230, 233, 249, 250, 264, 265, 266, 270, 285, 287, 327, 375, 379, 380, 381], mustInclude: ["الزيارة"], ctx: "topical الزيارة outside الزيارات" },
    // Round 56: composite occasion Imam bleed guard (#702) and morning-evening recall (#52, #306, #428, #429, #432, #433)
    { ids: [702], forbidTagSet: IMAM_TAG_SET, forbidLabel: "any Ma'sum tag", ctx: "composite Eid al-Fitr occasion entry" },
    { ids: [115, 116], mustInclude: ["النبي محمد"], ctx: "composite Mab'ath title Imam preserved" },
    { ids: [205], mustInclude: ["فاطمة الزهراء"], ctx: "composite Fatimah birth title Imam preserved" },
    { ids: [52, 306, 428, 429, 432, 433], mustInclude: ["الصباح والمساء"], ctx: "morning-evening window/trigger/label recall" }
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
  assert(quranTaggedIds.length === 35, `Expected exactly 35 genuine القرآن entries (24 khawas + 11 topical), got ${quranTaggedIds.length}`);

  const salawatShelfEntries = discoverable.filter(it => it.category === "الصلوات على المعصومين");
  assert(salawatShelfEntries.length === 21, `Expected 21 الصلوات على المعصومين entries, got ${salawatShelfEntries.length}`);
  for (const sEntry of salawatShelfEntries) {
    assert(!sEntry.tags.includes("الصلاة"), `ID ${sEntry.id} (الصلوات على المعصومين) must not carry ritual "الصلاة" tag (got ${JSON.stringify(sEntry.tags)})`);
  }
  for (const recPrayer of discoverable.filter(it => it.category === "الصلوات المستحبة" || it.category === "الصلوات اليومية")) {
    assert(recPrayer.tags.includes("الصلاة"), `ID ${recPrayer.id} (${recPrayer.category}) must retain "الصلاة" tag`);
  }

  // Round 76: Salat taxonomy & downstream classifier guards (#364, #422/#667, #439/#440/#442/#443, getFadilaHeading)
  {
    const item364 = allFullById.get(364);
    assert(Boolean(item364) && item364.type === "صلاة" && item364.category === "الأدعية المأثورة", `ID 364: must have type="صلاة" and category="الأدعية المأثورة", got type=${JSON.stringify(item364?.type)} category=${JSON.stringify(item364?.category)}`);
    assert(getCanonicalShelf({ ...item364, category: "" }) === "الأدعية المأثورة", `ID 364 fallback getCanonicalShelf must resolve to "الأدعية المأثورة"`);
    const getAllViews = id => [allFullById.get(id), indexById.get(id), homeById.get(id)];
    for (const dailyPrayerId of [439, 440, 442, 443]) {
      const [fullIt, idxIt, homeIt] = getAllViews(dailyPrayerId);
      assert(fullIt?.category === "الصلوات اليومية" && idxIt?.category === "الصلوات اليومية", `ID ${dailyPrayerId}: must be in shelf "الصلوات اليومية"`);
      assert(getCanonicalShelf({ ...fullIt, category: "" }) === "الصلوات اليومية", `ID ${dailyPrayerId}: fallback getCanonicalShelf must resolve to "الصلوات اليومية"`);
      assert([fullIt, idxIt, homeIt].every(v => !String(v?.about || "").includes("صلاة مستحبة")), `ID ${dailyPrayerId}: obligatory prayer must not carry "صلاة مستحبة" in about`);
      assert(!WorshipSchedule.isTaqibatDeed(fullIt) && !WorshipSchedule.isTaqibatDeed(homeIt), `ID ${dailyPrayerId}: daily prayer guide must not classify as taqibat`);
      assert(getFadilaHeading(fullIt) === "فضيلة هذه الصلاة", `ID ${dailyPrayerId}: daily prayer must show "فضيلة هذه الصلاة"`);
    }
    const item422 = allFullById.get(422);
    assert(WorshipSchedule.isTaqibatDeed(item422) && WorshipSchedule.isTaqibatDeed(allFullById.get(667)), "IDs #422 and #667 must classify as taqibat via isTaqibatDeed");
    const home422 = homeById.get(422);
    assert(Boolean(home422) && WorshipSchedule.isTaqibatDeed(home422), "Home-index #422 must classify as taqibat via isTaqibatDeed");
    const coreDhuhr = [{ id: "dhuhr", isCore: true, isObligatory: true }];
    const grouped422 = new Map([["dhuhr", [{ id: "m-422", name: item422.title, kind: item422.type, rawItem: item422 }]]]);
    const has422 = filters => (WorshipSchedule.filterWorshipSchedule(coreDhuhr, grouped422, [], { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, ...filters }).groupedMafatih.get("dhuhr") || []).some(d => d.id === "m-422");
    assert(!has422({ taqibat: false, adhkar: true }), "filterWorshipSchedule must hide #422 when taqibat=false");
    assert(has422({ taqibat: true, adhkar: false }), "filterWorshipSchedule must show #422 when taqibat=true and adhkar=false");
    for (const rakahIt of discoverable.filter(it => it.type === "صلوات ركعتية")) {
      assert(!WorshipSchedule.isTaqibatDeed(rakahIt), `ID ${rakahIt.id} (صلوات ركعتية): isTaqibatDeed must remain false`);
    }
    for (const [ids, expectedHeading] of [
      [[439, 440, 442, 443], "فضيلة هذه الصلاة"],
      [[364, 408, 571, 572, 577, 578, 638], "فضيلة هذا الدعاء"],
      [[406, 407, 409, 411, 412, 425, 435], "فضيلة هذه الآداب"],
      [[422, 667], "فضيلة هذا التعقيب"],
      [[445], "فضيلة هذا العمل"]
    ]) {
      for (const id of ids) {
        const actual = getFadilaHeading(allFullById.get(id));
        assert(actual === expectedHeading, `ID ${id} (type=صلاة): getFadilaHeading expected ${JSON.stringify(expectedHeading)}, got ${JSON.stringify(actual)}`);
      }
    }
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
  assert(fullById.get(561)?.home_section === "bedtime" && homeById.get(561)?.home_section === "bedtime", "ID 561: must retain home_section='bedtime'");
  assert(fullById.get(562)?.home_section === undefined && homeById.get(562)?.home_section === undefined, "ID 562 (night-waking dua): must not carry home_section='bedtime'");
  assert(fullById.get(562)?.execution_window?.start_anchor === "midnight" && fullById.get(562)?.execution_window?.end_anchor === "next_fajr", "ID 562: must use midnight -> next_fajr anchors");
  assert(fullById.get(578)?.execution_window?.trigger_position === "during", "ID 578: must declare trigger_position='during'");

  // Home index must stay lean (no category; tags present only when non-empty)
  for (const h of homeIndex) {
    assert(!("category" in h), `ID ${h.id}: category must not be emitted into mafatih_home_index.json`);
    if ("tags" in h) {
      assert(Array.isArray(h.tags) && h.tags.length > 0, `ID ${h.id}: empty tags array must be omitted from mafatih_home_index.json`);
    }
  }

  // Verify hardcoded ID sets removed from runtime JS
  runSourceChecks(assert, [
    { file: "assets/js/worship-engine.js", mustExclude: [["BEDTIME_SECTION_IDS", "worship-engine.js must not hardcode BEDTIME_SECTION_IDS"], ["PURPOSE_SPECIFIC_SECTION_IDS", "worship-engine.js must not hardcode PURPOSE_SPECIFIC_SECTION_IDS"]] },
    { file: "assets/js/pages/times.js", mustExclude: [["EDUCATIONAL_PROSTRATION_CARDS", "times.js must not hardcode EDUCATIONAL_PROSTRATION_CARDS"]] }
  ]);

  // Verify topical & high-intent recall + precision via memoized computeItemSearchFields + matchesItemSearchQuery on mafatih_index.json
  const discIndex = index.filter(isDiscoverableEntry);
  const discSearchFields = new Map(discIndex.map(it => [it, computeItemSearchFields(it)]));
  const getSearchFields = it => discSearchFields.get(it) ?? computeItemSearchFields(it);
  const runSearch = (q, sorted = false) => {
    const querySpec = buildExpandedQueryGroups(q);
    const matched = discIndex.filter(it => {
      const sf = getSearchFields(it);
      return sf && matchesItemSearchQuery(sf, querySpec);
    });
    const list = sorted ? sortSearchMatches(matched, querySpec, it => getSearchFields(it)._sTitle) : matched;
    return list.map(it => it.id);
  };
  const runSearchIds = q => runSearch(q, false);
  const runSortedSearchIds = q => runSearch(q, true);

  const queryCounts = {};
  for (const q of AUDIT_TOPICAL_QUERIES) {
    const hits = runSearchIds(q).length;
    queryCounts[q] = hits;
    const minFloor = q === "الحسد" ? 3 : 4;
    assert(hits >= minFloor, `Topical query ${JSON.stringify(q)} returned too few hits (${hits} < ${minFloor})`);
  }
  const highIntentHits = {};
  for (const [q, minHits] of HIGH_INTENT_QUERIES) {
    const matchedIds = runSearchIds(q);
    highIntentHits[q] = matchedIds;
    assert(matchedIds.length >= minHits, `High-intent query ${JSON.stringify(q)} returned too few hits (${matchedIds.length} < ${minHits})`);
  }
  const sorceryQueryOverlap = highIntentHits["إبطال السحر"].filter(id => highIntentHits["وقت السحر"].includes(id));
  assert(sorceryQueryOverlap.length === 0, `Queries "إبطال السحر" and "وقت السحر" must return disjoint result sets, found overlap: ${JSON.stringify(sorceryQueryOverlap)}`);

  const expectedDebtIds = [431, 481, 581, 582, 661];

  // Declarative search precision, recall, bleed-exclusion, and ranking table
  const searchRules = [
    // Debt, Suhur, sleep/insomnia, fever, awdhat, fear, short-root, proclitics, distress
    { queries: ["قضاء الدين", "أداء الدين", "الديون", "الدين", "المديون"], exactIds: expectedDebtIds, mustExclude: [473, 672] },
    { q: "السحور", minCount: 8, mustInclude: [140, 141, 142, 144, 145], mustExclude: [56, 58, 135, 136, 146, 208] },
    { queries: ["النوم", "نوم", "الأرق", "أرق"], exactCount: 9, mustInclude: [561], mustExclude: [441, 442, 443, 445, 446, 562] },
    { q: "الحمى", exactIds: [67, 525, 526, 527, 528, 529, 530, 531, 532] },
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
    { q: "دعاء للفرج", exactCount: 6, mustInclude: [65, 73, 307, 363, 591, 692] },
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
    { q: "سورة الإخلاص", sorted: true, exactCount: 7 },
    { queries: ["وجع الأسنان", "وجع الظهر", "وجع البطن", "وجع العين", "وجع الرأس", "وجع"], sorted: true, minCount: 1 },
    { q: "سيد الشهداء", sorted: true, mustInclude: [249, 252] },
    { q: "سلمان الفارسي", sorted: true, exactIds: [284, 283] },
    { q: "نافلة الليل", sorted: true, exactCount: 5, mustExclude: [140, 141, 142, 143, 144, 145] },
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
    { queries: ["السفر", "المسافر"], sorted: true, firstId: 645, mustInclude: [212, 645] },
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
    { q: "دعاء الفرج", sorted: true, exactCount: 6, firstId: 73, mustInclude: [73, 65, 307, 591, 692, 363] },
    // Round 39: Tier-first canonical ranking, punctuation, orthography, madda & proclitic precision
    { q: "سفر الإمام الرضا", sorted: true, firstId: 290, mustInclude: [290, 567] },
    { q: "الإمام علي", sorted: true, mustExclude: [635], mustInclude: [234, 22] },
    { q: "دعاء عرفة", sorted: true, firstId: 190, mustInclude: [190, 385] },
    { q: "دعاء السحر", sorted: true, firstId: 141, mustInclude: [141, 144] },
    { queries: ["دعاء كميل؟", "(دعاء كميل)", "دعاء: كميل", "كميل بن زياد"], sorted: true, exactIds: [51] },
    { q: "علي ابن ابي طالب", sorted: true, mustInclude: [93, 228] },
    // Round 49: natural Arabic devotional queries, preposition stopwords, homograph ranking, composite bleed & reference_note demotion
    { q: "دعاء للشفاء من المرض", sorted: true, firstId: 597, mustInclude: [597, 598] },
    { q: "دعاء للعين والحسد", sorted: true, mustInclude: [545] },
    { q: "دعاء لوجع الرأس", sorted: true, mustInclude: [510] },
    { q: "دعاء للسحر", sorted: true, firstId: 543, mustInclude: [543, 544] },
    { q: "دعاء للحمل", sorted: true, mustInclude: [524, 681], mustExclude: [124, 201, 205, 236] },
    { q: "دعاء للذرية", sorted: true, mustInclude: [524, 681, 682], mustExclude: [124, 201, 205, 236] },
    { q: "الولادة", sorted: true, exactCount: 6, mustInclude: [124, 201, 205, 236, 524, 681] },
    { q: "أحراز", sorted: true, mustExclude: [628, 638, 639, 640, 641, 642] },
    { q: "دعاء للسفر", sorted: true, firstId: 645, mustInclude: [645, 563, 567] },
    { queries: ["أم داوود", "دعاء أم داوود"], sorted: true, exactIds: [113] },
    { q: "دعاء بعد الفجر", sorted: true, mustInclude: [8, 426] },
    { q: "دعاء بعد الظهر", sorted: true, mustInclude: [4, 439] },
    { q: "دعاء بعد العصر", sorted: true, mustInclude: [5, 440] },
    { q: "دعاء بعد المغرب", sorted: true, mustInclude: [6, 442] },
    { q: "دعاء بعد العشاء", sorted: true, mustInclude: [7, 443] },
    { q: "زيارة أهل القبور", sorted: true, firstId: 331, mustInclude: [331] },
    { q: "صلاة الهدية للميت", sorted: true, mustInclude: [470, 471] },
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
    { q: "دعاء لسداد الدين", sorted: true, exactCount: 5, mustInclude: [431, 481, 581, 582, 661] },
    { queries: ["دعاء لتفريج الكرب", "دعاء لفك الكرب"], sorted: true, minCount: 20, mustInclude: [590, 608] },
    { q: "دعاء لتوسيع الرزق", sorted: true, minCount: 9, mustInclude: [576, 577, 578] },
    { queries: ["دعاء لتسهيل الزواج", "دعاء لتيسير الزواج"], sorted: true, exactIds: [369] },
    { q: "دعاء لتسهيل الولادة", sorted: true, exactCount: 2, mustInclude: [524, 681] },
    { q: "دعاء لتقوية الذاكرة", sorted: true, firstId: 700, mustInclude: [700, 501] },
    { q: "دعاء لبر الوالدين", sorted: true, exactIds: [672] },
    { q: "صلاة لليلة الرغائب", sorted: true, exactIds: [106] },
    { q: "لأداء الدين", sorted: true, exactCount: 5, mustInclude: expectedDebtIds },
    { q: "دعاء لإبطال السحر", sorted: true, exactCount: 2, firstId: 543, mustInclude: [543, 544], mustExclude: [614] },
    { q: "لإبطال السحر", sorted: true, exactCount: 2, mustInclude: [543, 544], mustExclude: [614] },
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
    { q: "زيارة الإمام علي السجاد", sorted: true, exactIds: [46, 233, 220] },
    // v116: 22-query Arabic search disambiguation, canonical synonym keys & tier-safe ranking
    { q: "دعاء علي", sorted: true, exactCount: 15, mustInclude: [93, 94] },
    { q: "زيارة علي", sorted: true, exactCount: 7, mustInclude: [236, 256] },
    { q: "صلاة علي", sorted: true, exactCount: 24 },
    { q: "مناجاة علي", sorted: true, exactIds: [93, 94] },
    { q: "حرز علي", sorted: true, exactIds: [635] },
    { q: "دعاء علي الهادي", sorted: true, exactCount: 1, mustInclude: [458] },
    { q: "دعاء علي النقي", sorted: true, exactCount: 1, mustInclude: [458] },
    { q: "صلاة علي بن موسى الرضا", sorted: true, exactCount: 4, firstId: 30, mustInclude: [30, 322] },
    { q: "صلاة على النبي", sorted: true, exactCount: 8, firstId: 497, mustInclude: [497, 314, 21] },
    { q: "الصلوات على النبي", sorted: true, exactCount: 8, firstId: 314, mustInclude: [314, 120, 148] },
    { q: "دعاء لليلة الجمعة", sorted: true, exactIds: [51] },
    { queries: ["للإمام علي", "بالإمام علي"], sorted: true, exactCount: 30, firstHasTag: "أمير المؤمنين", mustExclude: [635, 580, 589] },
    { q: "دعاء للإمام علي", sorted: true, exactCount: 30, firstHasTag: "أمير المؤمنين", mustExclude: [635, 580, 589] },
    { q: "دعاء في السجود", sorted: true, mustInclude: [411, 577, 578], mustExclude: [342] },
    { q: "دعاء عن الرضا", sorted: true, minCount: 10, firstHasTag: "الإمام الرضا", mustInclude: [287, 567, 627] },
    { q: "فك السحر", sorted: true, exactIds: [543, 544], firstId: 543 },
    { q: "دعاء لفك السحر", sorted: true, exactIds: [544] },
    { q: "وجع الضرس", sorted: true, exactCount: 3, mustInclude: [514, 515, 516] },
    { q: "ما بين الطلوعين", sorted: true, exactCount: 2, firstId: 410, mustInclude: [404, 410] },
    { q: "ما بين الغروب", sorted: true, minCount: 4, mustInclude: [442, 6, 441] },
    // Round 56: literal > synonym tier separation, devotional bridges, proclitic للسحر, الحسن protection, weekday prefix
    { q: "العافية", sorted: true, minCount: 10, mustInclude: [507, 508] },
    { q: "دعاء التوبة", sorted: true, firstId: 371, mustInclude: [371, 351] },
    { q: "الإمام المهدي", sorted: true, minCount: 10, mustInclude: [303, 76, 294] },
    { q: "المريض", sorted: true, firstId: 509, mustInclude: [509, 508] },
    { q: "السور والآيات", sorted: true, minCount: 20, firstId: 662, mustInclude: [662, 668] },
    { q: "دعاء للسحر", sorted: true, exactIds: [543, 544], firstId: 543, mustExclude: [364, 142, 365, 141, 144, 145] },
    { q: "للسحر", sorted: true, exactIds: [543, 544], firstId: 543, mustExclude: [364, 142, 365, 141, 144, 145] },
    { queries: ["المسبحة", "بالمسبحة"], sorted: true, firstId: 479, mustInclude: [479] },
    { queries: ["الصلاة على النبي", "الصلاة على محمد"], sorted: true, firstId: 314, mustInclude: [314, 120, 148] },
    { q: "صلاة الاستغاثة بالبتول", sorted: true, exactIds: [496] },
    { q: "دعاء على الظالم", sorted: true, exactIds: [252, 500], mustInclude: [252, 500] },
    { q: "دعاء الإمام الحسن", sorted: true, minCount: 2, mustInclude: [450], mustExclude: [580] },
    { q: "زيارة الإمام الحسن", sorted: true, minCount: 4, mustInclude: [44, 272, 293] },
    // Round 63: Arabic search recall, vocative splitting, Imam attribution & weekday tie-breaker
    { q: "قضاء الحاجة", sorted: true, minCount: 15, mustInclude: [595, 489] },
    { q: "تعويذة", sorted: true, exactCount: 33 },
    { queries: ["دعاء أوجاع", "دعاء ألم"], sorted: true, minCount: 5 },
    { q: "أدعية الفرج", sorted: true, exactCount: 6, mustInclude: [65, 73, 307, 363, 591, 692] },
    { q: "دعاء يامن ارجوه", sorted: true, mustInclude: [104, 617] },
    { q: "زيارة الإمام الحسن المجتبى", sorted: true, mustInclude: [44] },
    { q: "دعاء على الأعداء", sorted: true, mustInclude: [252, 500] },
    { q: "دعاء كميل لأمير المؤمنين", sorted: true, mustInclude: [51] },
    { q: "دعاء الصباح لأمير المؤمنين", sorted: true, mustInclude: [50] },
    // Stem-aware trailing hamza, negated clause stripping, morphological plurals, homonym exclusion & soft leading دعاء
    { queries: ["ماء", "الماء"], sorted: true, exactIds: [211], mustExclude: [569, 391, 396, 398] },
    { queries: ["داء", "الداء"], sorted: true, mustInclude: [354, 355, 358, 509] },
    { q: "ساحر", sorted: true, mustInclude: [543, 544] },
    { q: "دعاء يوم دحو الأرض", sorted: true, mustInclude: [180] },
    { q: "دعاء الحجاب", sorted: true, mustInclude: [653, 654, 655] },
    { queries: ["الحمل", "حمل"], sorted: true, mustInclude: [681, 524], mustExclude: [346] },
    { queries: ["سجود", "في السجود", "دعاء في السجود"], sorted: true, mustInclude: [411], mustExclude: [342] },
    // Round 76: fasting/distress synonyms and enriched metadata for #364 (قنوت الوتر) and #409 (الأذان والإقامة)
    { queries: ["الصوم", "صوم"], sorted: true, minCount: 7 },
    { q: "دعاء الصوم", sorted: true, minCount: 3 },
    { queries: ["قنوت الوتر", "دعاء القنوت"], sorted: true, mustInclude: [364] },
    { queries: ["الأذان", "الإقامة", "الأذان والإقامة"], sorted: true, mustInclude: [409] },
    { queries: ["القلق", "التوتر", "دعاء القلق"], sorted: true, minCount: 4, mustInclude: [432, 678] },
    { queries: ["الضيق النفسي", "ضيق الصدر"], sorted: true, minCount: 4, mustInclude: [678] },
    { queries: ["الاكتئاب", "الكآبة"], sorted: true, minCount: 4, mustInclude: [678] },
    { queries: ["الفزع", "الهلع"], sorted: true, minCount: 4 },
    // Round 82: Arabic morphological & semantic synonyms
    { q: "تعويذات", sorted: true, exactCount: 33 },
    { q: "مناجيات", sorted: true, exactCount: 30 },
    { q: "فطور", sorted: true, mustInclude: [135] },
    { q: "الذكاء", sorted: true, mustInclude: [366, 501] },
    { q: "الانتباه من النوم", sorted: true, mustInclude: [561, 562] },
    // Round 94: devotional phrase synonym recall with bleed guards
    { queries: ["رقية", "الرقية", "رقية شرعية"], sorted: true, minCount: 30, mustInclude: [548, 604, 545, 633], mustExclude: [351, 352, 600, 605] },
    { q: "قيام الليل", sorted: true, exactCount: 5, mustInclude: [445, 365, 561, 578, 364], mustExclude: [140, 141, 142, 143, 144, 145] },
    { q: "الباقيات الصالحات", sorted: true, exactIds: [419] },
    { q: "توسعة الرزق", sorted: true, minCount: 9, mustInclude: [646, 485, 486, 623, 576], mustExclude: [575] },
    { q: "تسهيل الأمور", sorted: true, minCount: 4, mustInclude: [591, 681, 524, 377] },
    { q: "الوقاية من البلاء", sorted: true, minCount: 6, mustInclude: [197, 73, 584, 464], mustExclude: [338, 680] }
  ];
  // Round 82: Deed-type recall, exact facet queries, prayer etiquette ranking, and adhkar/ahraz top-10 composition
  {
    const prayerTypeEntries = discIndex.filter(it => it.type === "صلاة");
    const prayerTypeIds = prayerTypeEntries.map(it => it.id);
    const salahHits = runSearchIds("صلاة");
    const missingPrayerTypeIds = prayerTypeIds.filter(id => !salahHits.includes(id));
    assert(prayerTypeIds.length === 23 && missingPrayerTypeIds.length === 0, `Round 83: query "صلاة" must recall all 23/23 type="صلاة" entries (missing ${JSON.stringify(missingPrayerTypeIds)})`);

    // Round 94: All 23 discoverable prayer entries carry "الصلاة" tag and "صلاة" vs "الصلاة" have identical ranking parity (#439 at rank 7)
    const untaggedPrayerIds = prayerTypeEntries.filter(it => !Array.isArray(it.tags) || !it.tags.includes("الصلاة")).map(it => it.id);
    assert(untaggedPrayerIds.length === 0, `Round 94: all 23 discoverable type="صلاة" entries must carry "الصلاة" tag (missing ${JSON.stringify(untaggedPrayerIds)})`);
    const salahSorted = runSortedSearchIds("صلاة");
    const alSalahSorted = runSortedSearchIds("الصلاة");
    jsonEq(alSalahSorted, salahSorted, `Round 94: "الصلاة" and "صلاة" must produce identical sorted rankings`);
    assert(salahSorted.indexOf(439) === 6 && alSalahSorted.indexOf(439) === 6, `Round 94: #439 must rank 7th (index 6) for both "صلاة" (${salahSorted.indexOf(439) + 1}) and "الصلاة" (${alSalahSorted.indexOf(439) + 1})`);

    for (const facetType of ["صلوات ركعتية", "زيارات وإذن دخول ووداع", "تسبيحات وتهليلات واستغفار", "سور وآيات ومرويات ومقدمات", "استخارة وتفاؤل"]) {
      const expectedFacetIds = discIndex.filter(it => it.type === facetType).map(it => it.id);
      const facetHits = runSearchIds(facetType);
      const missingFacetIds = expectedFacetIds.filter(id => !facetHits.includes(id));
      assert(expectedFacetIds.length > 0 && missingFacetIds.length === 0, `Round 82/83: exact facet query ${JSON.stringify(facetType)} must match 100% of its entries (missing ${JSON.stringify(missingFacetIds)})`);
    }

    // Round 83: Compound-type sub-term bleed prevention & scoped learn-shelf أحكام precision
    {
      const idhnIds = runSortedSearchIds("إذن الدخول");
      assert(idhnIds.length > 0 && idhnIds.includes(214) && idhnIds.includes(215), `Round 83: "إذن الدخول" must include entry-permission deeds #214/#215 (got ${JSON.stringify(idhnIds)})`);
      for (const badId of [254, 103, 299, 268]) {
        assert(!idhnIds.includes(badId), `Round 83: "إذن الدخول" must exclude unrelated ziyarah #${badId}`);
      }

      const wadaZiyarahIds = runSortedSearchIds("زيارة وداع");
      assert(wadaZiyarahIds.length === 4 && [376, 227, 288, 234].every(id => wadaZiyarahIds.includes(id)), `Round 83: "زيارة وداع" must return only genuine farewell ziyarat [376,227,288,234], got ${JSON.stringify(wadaZiyarahIds)}`);

      const wadaIds = runSortedSearchIds("وداع");
      assert(wadaIds.length === 5 && [372, 376, 227, 288, 234].every(id => wadaIds.includes(id)), `Round 83: "وداع" must return only genuine farewell deeds, got ${JSON.stringify(wadaIds)}`);

      for (const fq of ["استغفار", "التوبة"]) {
        const fIds = runSortedSearchIds(fq);
        for (const reqId of [423, 648, 502]) {
          assert(fIds.includes(reqId), `Round 83: ${JSON.stringify(fq)} must include genuine forgiveness deed #${reqId}`);
        }
        for (const badId of [95, 145, 147, 466, 413, 188, 184, 675]) {
          assert(!fIds.includes(badId), `Round 83: ${JSON.stringify(fq)} must exclude unrelated tasbih/tahlil deed #${badId}`);
        }
      }

      const tafaulIds = runSortedSearchIds("تفاؤل");
      jsonEq(tafaulIds, [685], `Round 83: "تفاؤل" must return only #685 without Istikhara bleed`);

      // Round 89: #685 summary prefix, #342 distress homograph, Arabic morphology, exact shelf ranking, and compound-shelf bleed guards
      const e685About = String(fullById.get(685)?.about || "");
      assert(e685About.length > 0 && !/استخارة|الاستخارة/.test(e685About), `Round 89: #685 about must not contain Istikhara prefix (got ${JSON.stringify(e685About)})`);
      for (const istQ of ["استخارة", "الاستخارة"]) {
        const istIds = runSortedSearchIds(istQ);
        assert(istIds.length > 0 && !istIds.includes(685), `Round 89: ${JSON.stringify(istQ)} must exclude Tafa'ul-only #685 (got ${JSON.stringify(istIds)})`);
      }
      for (const distQ of ["الهم", "الغم", "الفرج"]) {
        const distIds = runSortedSearchIds(distQ);
        assert(distIds.length > 0 && !distIds.includes(342), `Round 89: ${JSON.stringify(distQ)} must exclude funeral #342`);
      }

      const dailyShelfSorted = runSortedSearchIds("الصلوات اليومية");
      const idx434Daily = dailyShelfSorted.indexOf(434);
      for (const dailyId of [439, 440, 442, 443]) {
        const idx = dailyShelfSorted.indexOf(dailyId);
        assert(idx !== -1 && (idx434Daily === -1 || idx < idx434Daily), `Round 89: "الصلوات اليومية" must rank shelf member #${dailyId} ahead of #434 (got ${JSON.stringify(dailyShelfSorted.slice(0, 8))})`);
      }
      const ziyaratShelfSorted = runSortedSearchIds("الزيارات");
      const idx313Ziyarat = ziyaratShelfSorted.indexOf(313);
      assert(idx313Ziyarat === -1 || indexById.get(ziyaratShelfSorted[0])?.category === "الزيارات" && idx313Ziyarat > 0, `Round 89: "الزيارات" must rank shelf members ahead of #313 (got #${ziyaratShelfSorted[0]} first, #313 at ${idx313Ziyarat})`);

      for (const [q, reqIds] of [
        ["تسبيحة الزهراء", [413]],
        ["تسبيحات", [413]],
        ["الصلوات الواجبة", [439, 440, 442, 443]],
        ["صلاة واجبة", [439, 440, 442, 443]]
      ]) {
        const ids = runSortedSearchIds(q);
        for (const reqId of reqIds) {
          assert(ids.includes(reqId), `Round 89: ${JSON.stringify(q)} must include #${reqId} (got ${JSON.stringify(ids.slice(0, 10))})`);
        }
      }
      for (const morphQ of ["أدب", "حكم", "خاصية", "منسك"]) {
        assert(runSearchIds(morphQ).length > 0, `Round 89: devotional singular query ${JSON.stringify(morphQ)} must return relevant entries`);
      }
      const ayatIds = runSearchIds("آيات");
      for (const nonAyatId of [662, 664, 665, 667, 668, 670, 671]) {
        assert(!ayatIds.includes(nonAyatId), `Round 89: "آيات" must exclude non-ayah item #${nonAyatId} from خواص السور والآيات`);
      }
      for (const exactShelf of ["خواص السور والآيات", "أعمال ومناسك", "التعقيبات والأذكار"]) {
        const shelfMembers = discIndex.filter(it => it.category === exactShelf).map(it => it.id);
        const shelfHits = new Set(runSearchIds(exactShelf));
        const missing = shelfMembers.filter(id => !shelfHits.has(id));
        assert(missing.length === 0, `Round 89: exact shelf query ${JSON.stringify(exactShelf)} must return all shelf members (missing ${JSON.stringify(missing)})`);
      }

      const ahkamIds = runSortedSearchIds("أحكام");
      const leakedLearn = ahkamIds.filter(id => {
        const it = indexById.get(id);
        return it && it.category === "تعلم" && it.type !== "آداب وأحكام" && !/أحكام/.test(`${it.title || ""} ${it.about || ""}`);
      });
      assert(leakedLearn.length === 0, `Round 83: "أحكام" must exclude non-fiqh تعلم entries, leaked ${JSON.stringify(leakedLearn)}`);
    }

    for (const etiquetteQuery of ["آداب الصلاة", "أحكام الصلاة"]) {
      const sortedIds = runSortedSearchIds(etiquetteQuery);
      for (const reqId of [406, 407, 411]) {
        assert(sortedIds.includes(reqId), `Round 82: query ${JSON.stringify(etiquetteQuery)} must include #${reqId}`);
      }
      const idx342 = sortedIds.indexOf(342);
      const firstPrayerTypedIdx = sortedIds.findIndex(id => indexById.get(id)?.type === "صلاة");
      assert(firstPrayerTypedIdx !== -1 && (idx342 === -1 || firstPrayerTypedIdx < idx342), `Round 82: query ${JSON.stringify(etiquetteQuery)} must rank prayer-typed entries ahead of funeral #342 (got ${JSON.stringify(sortedIds.slice(0, 8))})`);
    }

    const adhkarTop10 = runSortedSearchIds("أذكار").slice(0, 10).map(id => indexById.get(id));
    assert(adhkarTop10.length === 10 && adhkarTop10.every(it => it && it.type !== "أعمال ومناسك"), `Round 82: top 10 for "أذكار" must contain zero boilerplate أعمال ومناسك entries (got ${JSON.stringify(adhkarTop10.map(it => [it?.id, it?.type]))})`);
    assert(adhkarTop10.slice(0, 3).every(it => it && (it.type === "تعقيبات" || it.type === "تسبيحات وتهليلات واستغفار")), `Round 82: top results for "أذكار" must lead with dedicated dhikr/taqibat entries`);

    const ahrazSorted = runSortedSearchIds("أحراز");
    const ahrazTop10 = ahrazSorted.slice(0, 10).map(id => indexById.get(id));
    assert(ahrazTop10.every(it => it && typeof it.title === "string" && it.title.includes("حرز")), `Round 82: top 10 for "أحراز" must rank "حرز" titles first (got ${JSON.stringify(ahrazTop10.map(it => [it?.id, it?.title]))})`);
    for (const exId of [628, 638, 639, 640, 641, 642]) {
      assert(!ahrazSorted.includes(exId), `Round 82: query "أحراز" must preserve exclusion of #${exId}`);
    }
  }
  // Round 56 & 63 relative ordering checks (literal vs synonym tiers & weekday prefix)
  const afiyahIds = runSortedSearchIds("العافية");
  assert(afiyahIds.indexOf(507) !== -1 && afiyahIds.indexOf(508) !== -1 && afiyahIds.indexOf(507) < afiyahIds.indexOf(508), `Query "العافية" must rank #507 ahead of #508, got ${JSON.stringify(afiyahIds.slice(0, 8))}`);
  const mahdiIds = runSortedSearchIds("الإمام المهدي");
  assert(mahdiIds.indexOf(303) < mahdiIds.indexOf(294) && mahdiIds.indexOf(76) < mahdiIds.indexOf(294), `Query "الإمام المهدي" must rank #303 and #76 ahead of #294, got ${JSON.stringify(mahdiIds.slice(0, 8))}`);
  const hasanZiyarahIds = runSortedSearchIds("زيارة الإمام الحسن");
  assert(hasanZiyarahIds.indexOf(44) !== -1 && hasanZiyarahIds.indexOf(272) !== -1 && hasanZiyarahIds.indexOf(44) < hasanZiyarahIds.indexOf(272), `Query "زيارة الإمام الحسن" must rank #44 ahead of #272, got ${JSON.stringify(hasanZiyarahIds)}`);
  assert(hasanZiyarahIds.indexOf(44) !== -1 && hasanZiyarahIds.indexOf(293) !== -1 && hasanZiyarahIds.indexOf(44) < hasanZiyarahIds.indexOf(293), `Query "زيارة الإمام الحسن" must rank #44 ahead of #293, got ${JSON.stringify(hasanZiyarahIds)}`);
  // Home index non-boilerplate about parity for #702 and #364
  const home702 = homeById.get(702);
  assert(Boolean(home702 && typeof home702.about === "string" && home702.about.includes("زكاة الفطرة")), "ID 702 must retain non-boilerplate about in data/mafatih_home_index.json");
  const home702Sf = computeItemSearchFields(home702);
  assert(matchesItemSearchQuery(home702Sf, buildExpandedQueryGroups("زكاة الفطرة")), "Home index search for 'زكاة الفطرة' must match #702 via projected about");
  const home364 = homeById.get(364);
  assert(Boolean(home364 && typeof home364.about === "string" && home364.about.includes("قنوت")), "ID 364 must retain non-boilerplate about in data/mafatih_home_index.json");
  const home364Sf = computeItemSearchFields(home364);
  assert(matchesItemSearchQuery(home364Sf, buildExpandedQueryGroups("قنوت الوتر")), "Home index search for 'قنوت الوتر' must match #364 via projected about");
  assert(matchesItemSearchQuery(home364Sf, buildExpandedQueryGroups("دعاء القنوت")), "Home index search for 'دعاء القنوت' must match #364 via projected about");
  for (const imamId of [50, 51, 54, 55]) {
    assert(fullById.get(imamId)?.tags?.includes("أمير المؤمنين"), `ID ${imamId}: must carry 'أمير المؤمنين' tag`);
  }
  const hasanNameIds = runSortedSearchIds("أبو الحسن");
  assert(hasanNameIds.includes(38) && hasanNameIds.includes(272), `Query "أبو الحسن" must still match #38 and #272, got ${JSON.stringify(hasanNameIds)}`);
  const surahQadrIds = runSortedSearchIds("سورة القدر");
  assert(surahQadrIds.includes(664) && surahQadrIds.indexOf(664) < surahQadrIds.indexOf(388), `Query "سورة القدر" must rank #664 above single-token surahs, got ${JSON.stringify(surahQadrIds)}`);
  const ashuraIds = runSortedSearchIds("عاشوراء");
  assert(ashuraIds.includes(263) && ashuraIds.includes(267) && ashuraIds.indexOf(263) < ashuraIds.indexOf(267), `Query "عاشوراء" must rank #263 ahead of #267, got ${JSON.stringify(ashuraIds)}`);

  // Stem-aware trailing-hamza normalization unit checks in normAr
  for (const [inp, exp] of [
    ["ماء", "ماء"], ["الماء", "الماء"], ["داء", "داء"], ["الداء", "الداء"], ["لداء", "لداء"],
    ["دعاء", "دعا"], ["شفاء", "شفا"], ["بلاء", "بلا"], ["عاشوراء", "عاشورا"], ["الزهراء", "الزهرا"]
  ]) {
    assert(normAr(inp) === exp, `normAr(${JSON.stringify(inp)}) expected ${JSON.stringify(exp)}, got ${JSON.stringify(normAr(inp))}`);
  }

  for (const rule of searchRules) {
    const queries = rule.queries || [rule.q];
    for (const q of queries) {
      const ids = rule.sorted ? runSortedSearchIds(q) : runSearchIds(q);
      if (rule.exactIds !== undefined) {
        jsonEq(ids, rule.exactIds, `Query ${JSON.stringify(q)} expected exact IDs`);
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
    ["حرز", "الحرز", { exactCount: 34 }], ["عوذة", "العوذة", { exactCount: 33 }], ["تعويذة", "التعويذة", { exactCount: 33 }],
    ["تعقيب", "التعقيب", { exactCount: 41 }], ["سجدة", "السجدة", { exactCount: 8 }], ["وفاة", "الوفاة", { exactCount: 2 }],
    ["أمراض", "مرض", { nonEmpty: true }], ["ميت", "أموات", { nonEmpty: true }], ["تعقيب", "تعقيبات", { exactCount: 41 }],
    ["ركعات", "ركعة", { nonEmpty: true }], ["معصوم", "المعصومين", { nonEmpty: true }], ["أئمة", "الإمام", { nonEmpty: true }],
    ["مرضى", "مريض", { nonEmpty: true }], ["قبر", "قبور", { nonEmpty: true }], ["سجود", "سجدة", { nonEmpty: true }],
    ["ولد", "أولاد", { nonEmpty: true }], ["مسجد", "مساجد", { nonEmpty: true }], ["شيطان", "شياطين", { nonEmpty: true }],
    ["نافلة", "النافلة", { exactCount: 5 }], ["دعاء", "الدعاء", { exactCount: 316 }], ["زيارة", "الزيارة", { exactCount: 97 }],
    ["صلاة", "الصلاة", { exactCount: 142 }],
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
    ["مريض", "المريض", { minCount: 10, mustInclude: [509] }],
    ["دعاء الحمى", "دعاء للحمى", { sorted: true, exactCount: 9, mustInclude: [67, 525, 532] }],
    ["دعاء الصداع", "دعاء للصداع", { sorted: true, exactCount: 1, mustInclude: [510] }],
    ["دعاء الحسد", "دعاء للحسد", { sorted: true, exactCount: 3, mustInclude: [545] }],
    ["دعاء العين", "دعاء للعين", { sorted: true, exactCount: 3, mustInclude: [540, 541, 545] }],
    ["سورة الفاتحة", "سورة الحمد", { exactCount: 3, mustInclude: [417, 487, 668] }],
    ["سورة الفاتحة", "الفاتحة", { exactCount: 3, mustInclude: [417, 487, 668] }]
  ];
  for (const [a, b, opts = {}] of parityPairs) {
    const fn = opts.sorted ? runSortedSearchIds : runSearchIds;
    const aIds = fn(a);
    const bIds = fn(b);
    if (opts.nonEmpty) assert(aIds.length > 0, `Query ${JSON.stringify(a)} must return non-empty results`);
    if (opts.exactCount !== undefined) assert(bIds.length === opts.exactCount, `Query ${JSON.stringify(b)} expected ${opts.exactCount} hits, got ${bIds.length}`);
    if (opts.minCount !== undefined) assert(bIds.length >= opts.minCount, `Query ${JSON.stringify(b)} returned too few hits (${bIds.length} < ${opts.minCount})`);
    for (const reqId of opts.mustInclude || []) assert(bIds.includes(reqId), `Query ${JSON.stringify(b)} must include #${reqId}`);
    jsonEq(aIds, bIds, `Query parity mismatch: ${JSON.stringify(a)} (${aIds.length}) vs ${JSON.stringify(b)} (${bIds.length})`);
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
    ["وحدة", "صلاة لحدة الذهن", false], ["وعيد", "زيارة من بعيد", false],
    ["العلي", "علي بن أبي طالب", false], ["العلي", "خاب الوافدون على غيرك", false], ["العلي", "أستودع الله العلي الأعلى", true],
    ["الأحد", "زيارة قبور شهداء أحد", false], ["الأحد", "يا واحد يا أحد", false], ["الأحد", "دعاء يوم الأحد", true]
  ];
  for (const [term, text, expected] of wordMatchCases) {
    assert(matchesArWord(normArSearch(text), normArSearch(term)) === expected, `matchesArWord(${JSON.stringify(text)}, ${JSON.stringify(term)}) expected ${expected}`);
  }

  // Targeted regression guards: idafa precision, Sahar ranking, unmapped bare الحمد, protected العلي & الأحد
  assert(buildExpandedQueryGroups("دعاء التوبة")?.isSoftLeadingForm === false, "Normal query 'دعاء التوبة' must keep isSoftLeadingForm=false");
  assert(!buildExpandedQueryGroups("دعاء الفرج")?.isSoftLeadingForm, "Normal query 'دعاء الفرج' must keep isSoftLeadingForm falsy");
  const sahurDuaIds = runSortedSearchIds("دعاء السحور");
  assert(sahurDuaIds[0] === 141 && sahurDuaIds[1] === 144, `Query "دعاء السحور" must rank #141 first and #144 second, got ${JSON.stringify(sahurDuaIds.slice(0, 5))}`);
  const bareHamdIds = runSearchIds("الحمد");
  assert(!bareHamdIds.includes(417) && !bareHamdIds.includes(487), `Bare "الحمد" must stay unmapped to Fatiha entries (#417/#487), got ${JSON.stringify(bareHamdIds)}`);
  const alAliIds = runSortedSearchIds("العلي");
  assert(alAliIds.length === 1 && alAliIds[0] === 550, `Query "العلي" must rank #550 first without bare على/علي collisions, got ${JSON.stringify(alAliIds.slice(0, 5))}`);
  assert(runSearchIds("علي").length >= 10, "Bare query 'علي' must remain intact after protecting 'العلي'");
  const alAhadIds = runSearchIds("الأحد");
  for (const badId of [225, 586, 616]) {
    assert(!alAhadIds.includes(badId), `Query "الأحد" must exclude bare أحد/أُحد collision #${badId}`);
  }
  const yawmAlAhadIds = runSearchIds("يوم الأحد");
  for (const okId of [10, 41, 42, 179, 705]) {
    assert(yawmAlAhadIds.includes(okId), `Query "يوم الأحد" must retain #${okId}`);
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
    const sf = targetItem ? getSearchFields(targetItem) : null;
    const rank = sf ? titleMatchRankExpanded(sf._sTitle, buildExpandedQueryGroups(rankQuery)) : -1;
    assert(rank === 2, `Title ranking for query ${JSON.stringify(rankQuery)} on #${targetId} (${targetItem?.title}) expected rank 2, got ${rank}`);
  }

  // All discoverable entries must rank #1 with tier 4 for their own exact title
  for (const it of discIndex) {
    const sortedIds = runSortedSearchIds(it.title);
    assert(sortedIds.length > 0 && sortedIds[0] === it.id, `Exact-title self-search for #${it.id} (${it.title}) must rank #${it.id} first, got ${JSON.stringify(sortedIds.slice(0, 3))}`);
    const tier = titleMatchTierExpanded(getSearchFields(it)._sTitle, buildExpandedQueryGroups(it.title));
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
    jsonEq(calIds, libIds, `Calendar vs. library search parity mismatch for query ${JSON.stringify(q)}`);
  }

  // Cold-cache saved-deed metadata temporal parity (all discoverable entries, 416 "مطلق", recurrence + temporal fallback)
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
    assert(mutlaqCount === 414, `Expected 414 "مطلق" cold-cache entries across ${discIndex.length} discoverable items, got ${mutlaqCount}`);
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
  assert(formatDeedMetaSubtitle("", "أدعية", { showShelf: true, showType: false, fallback: "إعمالي" }) === "إعمالي", "formatDeedMetaSubtitle with showType:false and empty shelf must use fallback");
  assert(formatDeedMetaSubtitle("المناجاة", "مناجاة") === "المناجاة", "formatDeedMetaSubtitle must deduplicate equivalent shelf and type");
  runSourceChecks(assert, [
    { file: "assets/js/search-helpers.js", mustExclude: [["_sCore", "search-helpers.js must not retain redundant _sCore field"]] },
    {
      file: "assets/js/pages/library.js",
      mustInclude: [["showType: false", "library.js must suppress redundant type labels in type-grouped cards and remove stale querySpec.groups check"]],
      mustExclude: [["coreHay", "library.js must not retain redundant coreHay field"], ["Array.isArray(querySpec.groups)", "library.js must suppress redundant type labels in type-grouped cards and remove stale querySpec.groups check"]]
    },
    {
      file: "assets/js/pages/calendar.js",
      mustInclude: [["areDeedMetaPartsEquivalent(catF, typeF)", "calendar.js must deduplicate equivalent type and category facet labels via shared helpers"], ["formatDeedMetaSubtitle(catF, typeF)", "calendar.js must deduplicate equivalent type and category facet labels via shared helpers"]],
      mustExclude: [["`${typeF} • ${catF}`", "calendar.js must deduplicate equivalent type and category facet labels via shared helpers"]]
    }
  ]);

  // Unified deed subtitle helper: 0 tautological subtitles across all discoverable entries
  const stripAl = s => String(s || "").replace(/(^|\s|و)ال/g, "$1");
  for (const it of discIndex) {
    const shelf = getCanonicalShelf(it);
    const type = typeof it.type === "string" ? it.type.trim() : "";
    const sub = formatDeedMetaSubtitle(shelf, type, { fallback: "إعمالي" });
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

  return validatorResult(
    "shelf-consistency",
    errors,
    `${discoverable.length} discoverable entries verified across 14 shelves & 14 types (0 mismatches, 100% tagged, home_section parity OK, topical recall: الشفاء=${queryCounts["الشفاء"]}, التحصين=${queryCounts["التحصين"]}, صلاة الليل=${queryCounts["صلاة الليل"]})`
  );
}

await runCli(import.meta.url, [validateCatalogIntegrity, validateCitations, validateRitualGuides, validateOrthography, validateShelfConsistency], { loadDatasets: true });
