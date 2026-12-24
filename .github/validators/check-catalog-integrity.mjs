/**
 * Consolidated Catalog Integrity Validator:
 * 1. Manifest SHA-256 verification (check-manifest)
 * 2. Full/Index/HomeIndex/Chunks/Deed-bundles parity (check-parity)
 * 3. Canonical duplicate & text overlap guards (check-duplicates)
 * 4. Orphaned data/ file detection & .assetsignore checks (check-orphans)
 */
import { existsSync } from "node:fs";
import {
  DETAIL_CHUNK_FIELDS,
  DETAIL_CHUNK_OMITTED_FIELDS,
  DETAIL_CHUNK_STEP,
  HTML_PAGES,
  INDEX_FIELDS,
  INDEX_OMITTED_FIELDS,
  listDataShardChunks,
  runCli,
  loadCoreDatasets,
  readJson,
  readText,
  repoPath,
  sha256Prefix32,
  walkFiles,
  createAssert,
  normalizeArabicCore,
  REQUIRED_DETAIL_CHUNK_FILES,
  REQUIRED_MANIFEST_FILES
} from "./lib/load-data.mjs";
import { HOME_INDEX_FIELDS, HOME_INDEX_OMITTED_FIELDS, buildHomeIndex, buildDetailChunks, compactExecutionWindow } from "./build-timing-catalog.mjs";
import { classifyWorshipItem } from "../../assets/js/worship-engine.js";

export { REQUIRED_DETAIL_CHUNK_FILES, REQUIRED_MANIFEST_FILES };

const HEX32_RE = /^[0-9a-f]{32}$/;

export function validateManifest(datasets) {
  const errors = [];
  const manifest = datasets?.manifest ?? readJson("data/catalog_manifest.json");

  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    errors.push("data/catalog_manifest.json must be a JSON object");
    return { name: "manifest", ok: false, errors, summary: "invalid manifest root" };
  }

  if (!Number.isInteger(manifest.version) || manifest.version < 1) {
    errors.push(`data/catalog_manifest.json invalid version: ${JSON.stringify(manifest.version)}`);
  }

  const files = manifest.files;
  if (!files || typeof files !== "object" || Array.isArray(files)) {
    errors.push("data/catalog_manifest.json missing 'files' object");
    return { name: "manifest", ok: false, errors, summary: "missing files object" };
  }

  const discoveredDetailChunks = listDataShardChunks("details", { stripDataPrefix: true });
  const requiredFiles = Array.from(new Set([...REQUIRED_MANIFEST_FILES, ...discoveredDetailChunks]));

  for (const required of requiredFiles) {
    if (!(required in files)) {
      errors.push(`data/catalog_manifest.json missing required tracked file: ${required}`);
    }
  }

  const entries = Object.entries(files);
  for (const [fname, expectedHash] of entries) {
    if (typeof expectedHash !== "string" || !HEX32_RE.test(expectedHash)) {
      errors.push(`data/catalog_manifest.json invalid 32-char lowercase hex hash for ${fname}: ${JSON.stringify(expectedHash)}`);
      continue;
    }
    const targetPath = repoPath("data", fname);
    if (!existsSync(targetPath)) {
      errors.push(`data/catalog_manifest.json references missing file: data/${fname}`);
      continue;
    }
    const actualHash = sha256Prefix32(targetPath);
    if (actualHash !== expectedHash) {
      errors.push(`data/catalog_manifest.json hash mismatch for data/${fname}: expected ${expectedHash}, got ${actualHash}`);
    }
  }

  return {
    name: "manifest",
    ok: errors.length === 0,
    errors,
    summary: `${entries.length} tracked runtime files verified (32-char SHA-256)`
  };
}

const INDEX_PARITY_FIELDS = INDEX_FIELDS.filter(field => field !== "id");

const CHUNK_STRING_FIELDS = ["arabic_text", "book", "part"];
const CHUNK_OPTIONAL_FIELDS = ["about", "guide", "fadila", "after_ziyarah", "primary_source_note", "subtemporal"];

const VALID_ENTRY_KINDS = new Set(["practice", "structural_note", "reference_note"]);
const VALID_REFERENCE_NOTE_TYPES = new Set([
  "فضائل وثواب وخواص",
  "سور وآيات ومرويات ومقدمات",
  "آداب وأحكام"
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

export function validateParity(datasets) {
  const errors = [];
  const { full, index, schedule, buckets } = datasets ?? loadCoreDatasets();
  const homeIndex = datasets?.homeIndex ?? readJson("data/mafatih_home_index.json");

  if (!Array.isArray(full) || full.length === 0) {
    errors.push("data/mafatih_full.json must be a non-empty array");
    return { name: "parity", ok: false, errors, summary: "invalid mafatih_full.json" };
  }
  if (!Array.isArray(index)) {
    errors.push("data/mafatih_index.json must be an array");
    return { name: "parity", ok: false, errors, summary: "invalid mafatih_index.json" };
  }

  const fullById = new Map();
  for (const item of full) {
    if (!Number.isInteger(item?.id)) {
      errors.push(`mafatih_full.json contains item with non-integer id: ${JSON.stringify(item?.id)}`);
      continue;
    }
    if (fullById.has(item.id)) {
      errors.push(`mafatih_full.json duplicate ID ${item.id}`);
    }
    fullById.set(item.id, item);
  }

  const indexById = new Map();
  for (const item of index) {
    if (!Number.isInteger(item?.id)) {
      errors.push(`mafatih_index.json contains item with non-integer id: ${JSON.stringify(item?.id)}`);
      continue;
    }
    if (indexById.has(item.id)) {
      errors.push(`mafatih_index.json duplicate ID ${item.id}`);
    }
    indexById.set(item.id, item);
  }

  if (fullById.size !== indexById.size) {
    errors.push(`Item count mismatch: mafatih_full.json has ${fullById.size}, mafatih_index.json has ${indexById.size}`);
  }

  for (const id of indexById.keys()) {
    if (!fullById.has(id)) {
      errors.push(`ID ${id}: present in data/mafatih_index.json but missing from data/mafatih_full.json`);
    }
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
      if (!fullById.has(id)) {
        errors.push(`ID ${idStr}: present in ${rel} but missing from data/mafatih_full.json`);
      }
      if (Math.floor(id / DETAIL_CHUNK_STEP) !== num) {
        errors.push(`ID ${idStr}: stored in ${rel} but expected in data/details/chunk_${Math.floor(id / DETAIL_CHUNK_STEP)}.json`);
      }
      if (seenChunkIds.has(id)) {
        errors.push(`ID ${idStr}: duplicated across detail chunks`);
      }
      seenChunkIds.add(id);
    }
  }

  let scheduledCount = 0;
  for (const item of full) {
    const id = item.id;
    const idStr = String(id);

    // 1. mafatih_index.json parity
    const idxItem = indexById.get(id);
    if (!idxItem) {
      errors.push(`ID ${id}: missing from data/mafatih_index.json`);
    } else {
      for (const field of INDEX_PARITY_FIELDS) {
        if (field === "requires_wudu") {
          const expected = item.requires_wudu === true ? true : undefined;
          if (idxItem.requires_wudu !== expected) {
            errors.push(`ID ${id}: 'requires_wudu' in data/mafatih_index.json must be omitted when false and true when true (got ${JSON.stringify(idxItem.requires_wudu)})`);
          }
          continue;
        }
        if (field === "content_status") {
          const expected = item.content_status && item.content_status !== "complete" ? item.content_status : undefined;
          if (idxItem.content_status !== expected || (expected === undefined && "content_status" in idxItem)) {
            errors.push(`ID ${id}: 'content_status' in data/mafatih_index.json must be omitted when "complete" (got ${JSON.stringify(idxItem.content_status)})`);
          }
          continue;
        }
        if (field === "entry_kind") {
          const expected = item.entry_kind && item.entry_kind !== "practice" ? item.entry_kind : undefined;
          if (idxItem.entry_kind !== expected || (expected === undefined && "entry_kind" in idxItem)) {
            errors.push(`ID ${id}: 'entry_kind' in data/mafatih_index.json must be omitted when "practice" (got ${JSON.stringify(idxItem.entry_kind)})`);
          }
          continue;
        }
        if (!stableEq(item[field], idxItem[field])) {
          errors.push(`ID ${id}: '${field}' diverges between data/mafatih_full.json and data/mafatih_index.json`);
        }
      }
      const rawRecurrence = typeof item.execution_window?.recurrence === "string" && item.execution_window.recurrence
        ? item.execution_window.recurrence
        : undefined;
      const expectedRecurrence = rawRecurrence && rawRecurrence !== "anytime" ? rawRecurrence : undefined;
      if (idxItem.recurrence !== expectedRecurrence || (expectedRecurrence === undefined && "recurrence" in idxItem)) {
        errors.push(`ID ${id}: hoisted 'recurrence' diverges between data/mafatih_full.json (${JSON.stringify(expectedRecurrence)}) and data/mafatih_index.json (${JSON.stringify(idxItem.recurrence)})`);
      }
      for (const omittedField of INDEX_OMITTED_FIELDS) {
        if (omittedField in idxItem) {
          errors.push(`ID ${id}: omitted field '${omittedField}' must not appear in slim data/mafatih_index.json`);
        }
      }
    }

    // 2. data/details/chunk_*.json combined chunk parity
    const chunkNum = Math.floor(id / DETAIL_CHUNK_STEP);
    const chunkRel = `data/details/chunk_${chunkNum}.json`;
    if (!chunkMap.has(chunkNum)) {
      if (!existsSync(repoPath(chunkRel))) {
        errors.push(`ID ${id}: missing chunk file ${chunkRel}`);
      } else {
        chunkMap.set(chunkNum, readJson(chunkRel));
      }
    }
    const detail = chunkMap.get(chunkNum)?.[idStr];
    if (!detail) {
      errors.push(`ID ${id}: missing from ${chunkRel}`);
    } else {
      for (const omittedField of DETAIL_CHUNK_OMITTED_FIELDS) {
        if (omittedField in detail) {
          errors.push(`ID ${id}: omitted field '${omittedField}' must not appear in ${chunkRel}`);
        }
      }
      for (const field of DETAIL_CHUNK_FIELDS) {
        if (field === "requires_wudu") {
          const expected = item.requires_wudu === true ? true : undefined;
          if (detail.requires_wudu !== expected || (expected === undefined && "requires_wudu" in detail)) {
            errors.push(`ID ${id}: 'requires_wudu' in ${chunkRel} must be omitted when false and true when true`);
          }
          continue;
        }
        if (field === "content_status") {
          const expected = item.content_status && item.content_status !== "complete" ? item.content_status : undefined;
          if (detail.content_status !== expected || (expected === undefined && "content_status" in detail)) {
            errors.push(`ID ${id}: 'content_status' in ${chunkRel} must be omitted when "complete"`);
          }
          continue;
        }
        if (field === "entry_kind") {
          const expected = item.entry_kind && item.entry_kind !== "practice" ? item.entry_kind : undefined;
          if (detail.entry_kind !== expected || (expected === undefined && "entry_kind" in detail)) {
            errors.push(`ID ${id}: 'entry_kind' in ${chunkRel} must be omitted when "practice"`);
          }
          continue;
        }
        if (field === "verification_status") {
          const expected = item.verification_status && item.verification_status !== "verified" ? item.verification_status : undefined;
          if (detail.verification_status !== expected || (expected === undefined && "verification_status" in detail)) {
            errors.push(`ID ${id}: 'verification_status' in ${chunkRel} must be omitted when "verified"`);
          }
          continue;
        }
        if (field === "timing_label") {
          const expected = typeof item.execution_window?.label_ar === "string" && item.execution_window.label_ar.trim()
            ? item.execution_window.label_ar.trim()
            : undefined;
          if (detail.timing_label !== expected || (expected === undefined && "timing_label" in detail)) {
            errors.push(`ID ${id}: 'timing_label' diverges between data/mafatih_full.json and ${chunkRel}`);
          }
          continue;
        }
        if (item[field] !== undefined && !stableEq(detail[field], item[field])) {
          errors.push(`ID ${id}: '${field}' diverges between data/mafatih_full.json and ${chunkRel}`);
        }
      }
      for (const field of CHUNK_STRING_FIELDS) {
        if ((detail[field] ?? "") !== (item[field] ?? "")) {
          errors.push(`ID ${id}: '${field}' diverges between data/mafatih_full.json and ${chunkRel}`);
        }
      }
      if (!Array.isArray(detail.citations)) {
        errors.push(`ID ${id}: missing compact 'citations' array in ${chunkRel}`);
      }
      if (!("subtemporal" in detail)) {
        errors.push(`ID ${id}: missing 'subtemporal' in ${chunkRel}`);
      }
      for (const field of CHUNK_OPTIONAL_FIELDS) {
        if (!stableEq(detail[field], item[field])) {
          errors.push(`ID ${id}: '${field}' diverges between data/mafatih_full.json and ${chunkRel}`);
        }
      }
    }

    if (!VALID_ENTRY_KINDS.has(item.entry_kind)) {
      errors.push(`ID ${id}: invalid entry_kind ${JSON.stringify(item.entry_kind)}`);
    }
    if (item.entry_kind === "reference_note" && !VALID_REFERENCE_NOTE_TYPES.has(item.type)) {
      errors.push(`ID ${id} (reference_note): invalid practice-only type ${JSON.stringify(item.type)}`);
    }
    if (EXPECTED_RECLASSIFIED_REFERENCE_TYPES.has(id) && item.type !== EXPECTED_RECLASSIFIED_REFERENCE_TYPES.get(id)) {
      errors.push(
        `ID ${id}: expected reclassified reference_note type ${JSON.stringify(EXPECTED_RECLASSIFIED_REFERENCE_TYPES.get(id))}, got ${JSON.stringify(item.type)}`
      );
    }

    // 3. data/calendar_schedule.json parity (including is_eve / include_eve flags)
    const isNonPracticeNote = item.entry_kind === "structural_note" || item.entry_kind === "reference_note";
    const hasFullCal = item.calendar_rules !== undefined;
    const schedRules = schedule[idStr];
    if (isNonPracticeNote && (hasFullCal || schedRules !== undefined)) {
      errors.push(`ID ${id} (${item.entry_kind}): must not have calendar_rules in mafatih_full.json or calendar_schedule.json`);
    } else if (hasFullCal) {
      scheduledCount++;
      if (!schedRules) {
        errors.push(`ID ${id}: has calendar_rules in data/mafatih_full.json but missing from data/calendar_schedule.json`);
      } else if (!stableEq(item.calendar_rules.map(r => {
        if (!r || typeof r !== "object" || r.is_eve !== false) return r;
        const { is_eve: _omit, ...rest } = r;
        return rest;
      }), schedRules)) {
        errors.push(`ID ${id}: calendar_rules (including is_eve/include_eve) diverges between data/mafatih_full.json and data/calendar_schedule.json`);
      }
    } else if (schedRules !== undefined) {
      errors.push(`ID ${id}: present in data/calendar_schedule.json but has no calendar_rules in data/mafatih_full.json`);
    }
  }

  for (const idStr of Object.keys(schedule)) {
    if (!fullById.has(Number(idStr))) {
      errors.push(`ID ${idStr}: present in data/calendar_schedule.json but missing from data/mafatih_full.json`);
    }
    const rules = schedule[idStr];
    if (Array.isArray(rules)) {
      for (const r of rules) {
        if (r && typeof r === "object" && "is_eve" in r && r.is_eve === false) {
          errors.push(`ID ${idStr}: calendar_schedule.json rule must omit redundant is_eve: false`);
        }
      }
    }
  }
  if (buckets && typeof buckets === "object") {
    for (const [sec, val] of Object.entries(buckets)) {
      if (sec === "version") continue;
      if (!val || typeof val !== "object" || Object.keys(val).length === 0) {
        errors.push(`data/calendar_schedule.json buckets.${sec} must be omitted when empty`);
        continue;
      }
      const entries = sec === "monthly_last_day" ? [[sec, val]] : Object.entries(val);
      for (const [k, b] of entries) {
        if (!b || typeof b !== "object" || Object.keys(b).length === 0) {
          errors.push(`data/calendar_schedule.json buckets.${sec}["${k}"] must be omitted when empty`);
          continue;
        }
        if (Array.isArray(b.eve_after_sunset) && b.eve_after_sunset.length === 0) {
          errors.push(`data/calendar_schedule.json buckets.${sec}["${k}"] must omit empty eve_after_sunset array`);
        }
        if (Array.isArray(b.daytime) && b.daytime.length === 0) {
          errors.push(`data/calendar_schedule.json buckets.${sec}["${k}"] must omit empty daytime array`);
        }
      }
    }
  }

  // 5. data/mafatih_home_index.json parity & canonical_id closure
  if (!Array.isArray(homeIndex)) {
    errors.push("data/mafatih_home_index.json must be an array");
  } else {
    const homeById = new Map();
    for (const item of homeIndex) {
      if (!Number.isInteger(item?.id)) {
        errors.push(`mafatih_home_index.json contains item with non-integer id: ${JSON.stringify(item?.id)}`);
        continue;
      }
      if (homeById.has(item.id)) {
        errors.push(`mafatih_home_index.json duplicate ID ${item.id}`);
      }
      homeById.set(item.id, item);
      const fullItem = fullById.get(item.id);
      if (!fullItem) {
        errors.push(`ID ${item.id}: present in data/mafatih_home_index.json but missing from data/mafatih_full.json`);
        continue;
      }
      for (const omitted of HOME_INDEX_OMITTED_FIELDS) {
        if (omitted in item) {
          errors.push(`ID ${item.id}: omitted field '${omitted}' must not appear in data/mafatih_home_index.json`);
        }
      }
      for (const field of HOME_INDEX_FIELDS) {
        if (field === "requires_wudu") {
          const expected = fullItem.requires_wudu === true ? true : undefined;
          if (item.requires_wudu !== expected) {
            errors.push(`ID ${item.id}: 'requires_wudu' in data/mafatih_home_index.json must be omitted when false and true when true`);
          }
          continue;
        }
        if (field === "hero_eligible") {
          const expected = fullItem.hero_eligible === true ? true : undefined;
          if (item.hero_eligible !== expected) {
            errors.push(`ID ${item.id}: 'hero_eligible' in data/mafatih_home_index.json must be omitted when false and true when true`);
          }
          continue;
        }
        if (field === "schedule_anchor") {
          const expected = fullItem.schedule_anchor === null ? undefined : fullItem.schedule_anchor;
          if (item.schedule_anchor !== expected) {
            errors.push(`ID ${item.id}: 'schedule_anchor' in data/mafatih_home_index.json must be omitted when null`);
          }
          continue;
        }
        if (field === "content_status") {
          const expected = fullItem.content_status && fullItem.content_status !== "complete" ? fullItem.content_status : undefined;
          if (item.content_status !== expected || (expected === undefined && "content_status" in item)) {
            errors.push(`ID ${item.id}: 'content_status' in data/mafatih_home_index.json must be omitted when "complete"`);
          }
          continue;
        }
        if (field === "entry_kind") {
          const expected = fullItem.entry_kind && fullItem.entry_kind !== "practice" ? fullItem.entry_kind : undefined;
          if (item.entry_kind !== expected || (expected === undefined && "entry_kind" in item)) {
            errors.push(`ID ${item.id}: 'entry_kind' in data/mafatih_home_index.json must be omitted when "practice"`);
          }
          continue;
        }
        if (field === "execution_window") {
          if (!stableEq(compactExecutionWindow(fullItem.execution_window), item.execution_window)) {
            errors.push(`ID ${item.id}: 'execution_window' diverges between data/mafatih_full.json and data/mafatih_home_index.json`);
          }
          continue;
        }
        if (!stableEq(fullItem[field], item[field])) {
          errors.push(`ID ${item.id}: '${field}' diverges between data/mafatih_full.json and data/mafatih_home_index.json`);
        }
      }
      if (item.schedule_mode === "excluded") {
        errors.push(`ID ${item.id}: excluded row must not appear in data/mafatih_home_index.json`);
      } else if (item.execution_window?.recurrence === "anytime") {
        errors.push(`ID ${item.id}: dead anytime row must not appear in data/mafatih_home_index.json`);
      }
    }
    for (const excludedId of [20, 143, 555]) {
      if (homeById.has(excludedId)) {
        errors.push(`ID ${excludedId}: excluded duplicate must be omitted from data/mafatih_home_index.json`);
      }
    }
    const item182 = fullById.get(182);
    if (!item182) {
      errors.push("ID 182: missing from data/mafatih_full.json");
    } else {
      const cls182 = classifyWorshipItem(item182);
      if (cls182.mode !== "timed" || cls182.anchor !== "fajr") {
        errors.push(`ID 182: classifyWorshipItem expected mode='timed' anchor='fajr', got mode=${JSON.stringify(cls182.mode)} anchor=${JSON.stringify(cls182.anchor)}`);
      }
    }
    for (const item of homeIndex) {
      if (item?.canonical_id !== undefined && !homeById.has(item.canonical_id)) {
        errors.push(`ID ${item.id}: canonical_id target ${item.canonical_id} missing from data/mafatih_home_index.json`);
      }
    }
    const expectedHome = buildHomeIndex(full, buckets);
    const expectedHomeById = new Map(expectedHome.map(item => [item.id, item]));
    if (homeById.size !== expectedHomeById.size) {
      errors.push(
        `data/mafatih_home_index.json row count mismatch: expected ${expectedHomeById.size}, got ${homeById.size}`
      );
    }
    for (const id of expectedHomeById.keys()) {
      if (!homeById.has(id)) {
        errors.push(`ID ${id}: expected in data/mafatih_home_index.json but missing`);
      }
    }
    for (const id of homeById.keys()) {
      if (!expectedHomeById.has(id)) {
        errors.push(`ID ${id}: unexpected extra row in data/mafatih_home_index.json`);
      }
    }
  }

  // 6. Combined detail chunk exact structural parity
  const expectedDetailChunks = buildDetailChunks(full);
  if (chunkMap.size !== expectedDetailChunks.size) {
    errors.push(`Combined detail chunk count mismatch: expected ${expectedDetailChunks.size}, got ${chunkMap.size}`);
  }
  for (const [chunkNum, expectedChunk] of expectedDetailChunks.entries()) {
    const actualChunk = chunkMap.get(chunkNum);
    if (!actualChunk) {
      errors.push(`Missing combined detail chunk data/details/chunk_${chunkNum}.json`);
      continue;
    }
    if (!stableEq(actualChunk, expectedChunk)) {
      errors.push(`Combined detail chunk data/details/chunk_${chunkNum}.json diverges from buildDetailChunks(full)`);
    }
  }

  return {
    name: "parity",
    ok: errors.length === 0,
    errors,
    summary: `${full.length} records verified across index, home_index (${Array.isArray(homeIndex) ? homeIndex.length : 0} rows), ${chunkMap.size} combined chunks, and ${scheduledCount} scheduled rules`
  };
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
  ["139-176", "Distinct complementary Ramadan night prayer entries: 1000-rak'ah schedule & Laylat al-Qadr inter-rak'ah dua (139) vs Ramadan nights nawafil & canonical supplication (176)"],
  ["328-383", "Distinct canonical Imamzadeh Ziyarahs: Khatima 1 Ziyarah of the Children of the Imams (328) vs Mulhaqat 2 Ziyarah opening with salutation to the Prophet (383)"],
  ["67-526", "Distinct Mafatih entries for Hirz al-Nur: Bab 1 general Hirz of Lady Fatimah (67) vs al-Baqiyat al-Salihat fever ta'widh #2 (526)"],
  ["426-549", "Standalone morning protection dua (549) embedded inside longer Fajr ta'qibat collection (426)"],
  ["513-514", "Standalone toothache Quranic verse 27:88 (514) embedded inside longer mouth-and-tooth pain dua (513)"],
  ["8-430", "Standalone post-Fajr comprehensive dua (430) embedded inside Fajr ta'qibat collection (8)"],
  ["426-430", "Standalone post-Fajr comprehensive dua (430) embedded inside Fajr ta'qibat collection (426)"],
  ["136-303", "Standalone salawat on Imam al-Mahdi (303) excerpted from Dua al-Iftitah (136)"],
  ["277-291", "Distinct Mafatih ziyarahs sharing the canonical dual-Imam salutation formula: Kadhimayn (277) vs Askariyyayn (291)"]
]);

function normalizeArabicText(text) {
  if (typeof text !== "string" || !text) return "";
  return normalizeArabicCore(text)
    .replace(/[^\u0621-\u064A0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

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

export function validateDuplicates(datasets) {
  const { errors, assert } = createAssert();
  const { full } = datasets ?? loadCoreDatasets();
  const byId = new Map(full.map(item => [item.id, item]));

  // 1. Regression locks for curated Wave 8/10/15/16 canonical duplicate links
  const expectedCanonicalLinks = [
    [278, 220],
    [300, 49],
    [521, 520],
    [555, 447],
    [565, 642],
    [609, 71],
    [677, 661]
  ];
  for (const [dupId, canonId] of expectedCanonicalLinks) {
    const item = byId.get(dupId);
    assert(
      Boolean(item) && item.canonical_id === canonId && item.schedule_mode === "excluded",
      `ID ${dupId}: expected canonical_id=${canonId} with schedule_mode='excluded' (got canonical_id=${JSON.stringify(item?.canonical_id)}, schedule_mode=${JSON.stringify(item?.schedule_mode)})`
    );
  }
  const item77 = byId.get(77);
  assert(
    Boolean(item77) && item77.canonical_id === undefined && item77.schedule_mode !== "excluded",
    `ID 77 (المناجاة الخمس عشرة): must remain a standalone anthology without canonical_id or schedule_mode='excluded' (got canonical_id=${JSON.stringify(item77?.canonical_id)}, schedule_mode=${JSON.stringify(item77?.schedule_mode)})`
  );
  // Reject any lossy canonical_id redirect where source text is more than 2x the target text
  for (const item of full) {
    if (item.canonical_id === undefined) continue;
    const target = byId.get(item.canonical_id);
    if (!target) continue;
    const srcLen = typeof item.arabic_text === "string" ? item.arabic_text.length : 0;
    const tgtLen = typeof target.arabic_text === "string" ? target.arabic_text.length : 0;
    if (tgtLen > 0 && srcLen > 2 * tgtLen) {
      errors.push(
        `Lossy canonical_id link on ID ${item.id} -> ${item.canonical_id}: source arabic_text.length (${srcLen}) > 2 * target.arabic_text.length (${tgtLen})`
      );
    }
  }
  const item432 = byId.get(432);
  const item475 = byId.get(475);
  assert(
    Boolean(item432) && item432.canonical_id === undefined && item432.schedule_mode !== "excluded" &&
    Boolean(item475) && item475.canonical_id === undefined && item475.schedule_mode !== "excluded",
    "IDs 432 and 475 must remain distinct unlinked practices"
  );
  // Wave 15: ID 502 (Salat for Forgiveness of Sins) must NOT link to unrelated ID 492 (Salat al-Hajah with Hawqalah)
  const item492 = byId.get(492);
  const item502 = byId.get(502);
  assert(
    Boolean(item492) && item492.canonical_id === undefined && item492.schedule_mode !== "excluded" &&
    Boolean(item502) && item502.canonical_id === undefined && item502.schedule_mode !== "excluded",
    `IDs 492 and 502 must remain distinct unlinked practices (got 502 canonical_id=${JSON.stringify(item502?.canonical_id)}, schedule_mode=${JSON.stringify(item502?.schedule_mode)})`
  );
  // Wave 15: Distinct canonical pairs (308/374, 139/176, 328/383) and Wave 16 distinct fever ta'widh narrations (525/527) must remain active unlinked practices
  for (const distinctId of [308, 374, 139, 176, 328, 383, 525, 527]) {
    const dItem = byId.get(distinctId);
    assert(
      Boolean(dItem) && dItem.canonical_id === undefined && dItem.schedule_mode !== "excluded",
      `ID ${distinctId}: must remain a distinct active practice without canonical_id or schedule_mode='excluded'`
    );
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

  return {
    name: "duplicates",
    ok: errors.length === 0,
    errors,
    summary: `${activePractices.length} active practices checked (0 unlinked duplicate pairs, 0 unlinked composite containers, ${reviewedExceptionsUsed} reviewed exceptions)`
  };
}

// Canonical non-runtime source/schema files intentionally kept under data/
// and excluded from Cloudflare Static Assets deployment via .assetsignore.
const ALLOWLISTED_SOURCE_DATA_FILES = new Set([
  "data/mafatih_full.json"
]);

export function validateOrphans() {
  const errors = [];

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
  const runtimeLoadsDetailChunks = /data\/details\/chunk_\$\{/.test(catalogSyncText);

  // Read .assetsignore to ensure allowlisted non-runtime source files are excluded from edge deployment
  const ignoreSet = new Set(
    readText(".assetsignore")
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean)
  );
  for (const allowed of ALLOWLISTED_SOURCE_DATA_FILES) {
    if (!ignoreSet.has(allowed)) {
      errors.push(`.assetsignore must exclude allowlisted source file: ${allowed}`);
    }
  }

  // 2. Walk every file under data/ and flag any unreferenced non-allowlisted file
  const allDataFiles = walkFiles("data");
  let chunkCount = 0;
  for (const rel of allDataFiles) {
    if (/^data\/details\/chunk_\d+\.json$/.test(rel)) {
      chunkCount++;
      if (!runtimeLoadsDetailChunks) {
        errors.push(`Orphaned detail chunk not loaded by assets/js/catalog-sync.js: ${rel}`);
      }
      continue;
    }
    if (ALLOWLISTED_SOURCE_DATA_FILES.has(rel)) {
      continue;
    }
    if (!referenced.has(rel)) {
      errors.push(`Orphaned file under data/ with zero runtime references: ${rel}`);
    }
  }

  return {
    name: "orphans",
    ok: errors.length === 0,
    errors,
    summary: `${allDataFiles.length} data/ files checked (${chunkCount} combined detail chunks, ${ALLOWLISTED_SOURCE_DATA_FILES.size} allowlisted source file, 0 orphans)`
  };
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
  return {
    name: "catalog-integrity",
    ok: errors.length === 0,
    errors,
    summary: parts.map(p => `${p.name}: ${p.summary}`).join(" | ")
  };
}

await runCli(import.meta.url, validateCatalogIntegrity, { loadDatasets: true });
