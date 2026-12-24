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
  DETAIL_CHUNK_COUNT,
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
  stripArabicDiacritics,
  REQUIRED_DETAIL_CHUNK_FILES,
  REQUIRED_MANIFEST_FILES
} from "./lib/load-data.mjs";
import { HOME_INDEX_FIELDS, HOME_INDEX_OMITTED_FIELDS, buildHomeIndex, buildDetailChunks, compactExecutionWindow, computeVerificationTier, projectCompactCitation } from "./build-timing-catalog.mjs";
import WorshipSchedule, { classifyWorshipItem } from "../../assets/js/worship-engine.js";
import { getVerificationTier } from "../../assets/js/provenance-popover.js";
import * as WorshipStationGuides from "../../assets/js/pages/times-interactions.js";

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
const AUDITED_PRACTICE_IDS = [95, 211, 248, 269, 282, 419, 420, 427, 429, 445, 466, 468, 683, 702];
const AUDITED_REFERENCE_NOTE_IDS = [
  70, 221, 226, 233, 290, 310, 327, 332, 333, 334, 337, 340,
  341, 346, 348, 379, 409, 411, 422, 478, 494, 671, 679, 690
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
const SEASONAL_AMAL_PROCEDURAL_RE = /(?:غسل|يغتسل|وضوء|يتوضأ|صلاة|يصلي|ركع|زيارة|يزور|سورة|صيام|يصوم|يستحب|يقرأ|يكبر|سجدة|تسبيح|تصدق|صدقة|اعتكاف)/;

// Explicit multi-rak'ah post-ziyarah prescriptions (>2 rak'ahs) that must not be contradicted by ركعتي الزيارة
const ZIYARAH_EXPLICIT_MULTI_RAKAH_SPECS = [
  { label: "ست ركعات", textRe: /(?:فتصلي|فيصلي|يصلي|صلاة)\s+ست\s+ركعات/, guideRe: /ست\s+ركعات/ },
  { label: "أربع ركعات", textRe: /(?:فتصلي|فيصلي|يصلي|صلاة)\s+أربع\s+ركعات/, guideRe: /أربع\s+ركعات/ },
  { label: "ثماني ركعات", textRe: /(?:فتصلي|فيصلي|يصلي|صلاة)\s+ثماني\s+ركعات/, guideRe: /ثماني\s+ركعات/ }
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

// Wave 18: Canonical opening, closing, and minimum-length locks for 12 restored seasonal A'mal entries + IDs 70, 226, 671
const WAVE18_RESTORED_CHECKS = [
  { id: 18, minLen: 5600, opening: "ليلة الجمعة ليلة شريفة عظيمة الفضل", closing: "وطاعته كمحمد صلى الله عليه وآله" },
  { id: 37, minLen: 1550, opening: "وقت عصر يوم الجمعة من أشرف", closing: "ظهورك والفرج فيه للمؤمنين على يدك" },
  { id: 70, minLen: 700, opening: "روي في خبر جبرئيل عليه السلام", closing: "أعوذ بك أن أذل أو أخزى" },
  { id: 108, minLen: 1150, opening: "اليوم الأول من شهر رجب يوم", closing: "ولا قوة إلا بالله العلي العظيم" },
  { id: 112, minLen: 1350, opening: "يوم النصف من شهر رجب يوم", closing: "أن تصلي على محمد وأهل بيته" },
  { id: 115, minLen: 1100, opening: "ليلة السابع والعشرين من شهر رجب", closing: "ثم اقرأ ما شئت من الدعاء." },
  { id: 161, minLen: 1100, opening: "ليلة الحادي والعشرين من شهر رمضان", closing: "ولا تفعل بي ما أنا أهله" },
  { id: 172, minLen: 1350, opening: "من بقية أعمال ليلة الحادي والعشرين", closing: "من شعر وشمر الميزر وطوى فراشه" },
  { id: 174, minLen: 1400, opening: "آخر ليلة من شهر رمضان ليلة", closing: "ذنوبنا وتقبل منا صلواتنا وصيامنا وقيامنا" },
  { id: 175, minLen: 900, opening: "اليوم الثلاثون من شهر رمضان هو", closing: "مغفرتك والفوز بالجنة والنجاة من النار" },
  { id: 178, minLen: 1600, opening: "ليلة عيد الفطر ليلة شريفة لا", closing: "خفت الرد فكن أسير الحزن الطويل" },
  { id: 204, minLen: 700, opening: "يوم الثالث من جمادى الثانية هو", closing: "المكرمين من أهل السموات وأهل الأرضين" },
  { id: 210, minLen: 1350, opening: "يوم النيروز يوم مبارك روى فيه", closing: "أحتاج إليه يا ذا الجلال والإكرام" },
  { id: 226, minLen: 950, opening: "يستحب لزائر المدينة المنورة أن يزور", closing: "أمر الدنيا والآخرة يا أرحم الراحمين" },
  { id: 671, minLen: 900, opening: "سورة الملك — وهي سورة «تبارك", closing: "في قبري، برحمتك يا أرحم الراحمين»." }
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

      // 5g. Wave 18: Every active أعمال ومناسك practice entry must contain procedural ritual markers
      if (item.type === "أعمال ومناسك" && item.canonical_id === undefined && !SEASONAL_AMAL_PROCEDURAL_RE.test(cleanText)) {
        errors.push(`ID ${id} (${item.title}): active أعمال ومناسك entry lacks procedural ritual markers in arabic_text`);
      }

      // 5h. Wave 18: Generalized ziyarah rak'ah parity check against explicit multi-rak'ah counts in arabic_text
      if (item.type === "زيارات وإذن دخول ووداع") {
        const cleanPerf = stripArabicDiacritics(perf, { stripTatweel: true });
        const cleanAfter = stripArabicDiacritics(afterZiyarah, { stripTatweel: true });
        for (const spec of ZIYARAH_EXPLICIT_MULTI_RAKAH_SPECS) {
          if (spec.textRe.test(cleanText)) {
            if (ZIYARAH_RAKAH_PHRASE_RE.test(cleanPerf) || !spec.guideRe.test(cleanPerf)) {
              errors.push(`ID ${id} (${item.title}): arabic_text prescribes '${spec.label}' but guide.performance does not match (${JSON.stringify(perf)})`);
            }
            if (cleanAfter && (ZIYARAH_RAKAH_PHRASE_RE.test(cleanAfter) || !spec.guideRe.test(cleanAfter))) {
              errors.push(`ID ${id} (${item.title}): arabic_text prescribes '${spec.label}' but after_ziyarah does not match (${JSON.stringify(afterZiyarah)})`);
            }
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

  // 6b. Unified restored flagship & canonical wave checks (Waves 11, 13B, 14A, 14B, 15, 16, 17, 18)
  const restoredWaves = [
    { strictEditorial: false, checks: WAVE11_FLAGSHIP_CHECKS },
    {
      strictEditorial: true,
      checks: [
        ...WAVE13B_MUNAJAT_CHECKS, ...WAVE13B_SEASONAL_CHECKS, ...WAVE14A_SEASONAL_CHECKS,
        ...WAVE14B_RESTORED_CHECKS, ...WAVE15_RESTORED_CHECKS, ...WAVE16_RESTORED_CHECKS,
        ...WAVE17_RESTORED_CHECKS, ...WAVE18_RESTORED_CHECKS
      ]
    }
  ];
  for (const { strictEditorial, checks } of restoredWaves) {
    for (const check of checks) {
      const item = fullById.get(check.id);
      if (!item) { errors.push(`ID ${check.id}: missing restored canonical entry`); continue; }
      const rawText = (item.arabic_text || "").trim();
      const cleanText = stripArabicDiacritics(rawText, { stripTatweel: true });
      if (rawText.length < check.minLen) errors.push(`ID ${check.id} (${item.title}): restored text too short (${rawText.length} < ${check.minLen} chars)`);
      if (!cleanText.includes(check.opening)) errors.push(`ID ${check.id} (${item.title}): missing canonical opening '${check.opening}'`);
      if (check.closing && !cleanText.includes(check.closing)) errors.push(`ID ${check.id} (${item.title}): missing canonical closing '${check.closing}'`);
      if (NUMBERED_SUMMARY_LIST_RE.test(rawText)) errors.push(`ID ${check.id} (${item.title}): restored entry must not contain numbered summary outline`);
      if (BIMA_YASHA_PLACEHOLDER_RE.test(cleanText)) errors.push(`ID ${check.id} (${item.title}): restored entry must not contain 'بما يشاء'/'بما يحب' placeholder`);
      if (strictEditorial) {
        if (rawText.includes("،") && rawText.includes(".") && /[\u064E\u064F\u0650]\u0651/.test(rawText)) errors.push(`ID ${check.id} (${item.title}): restored entry must not carry editorial fingerprint`);
        if (EDITORIAL_TITLE_LINE_RE.test(cleanText)) errors.push(`ID ${check.id} (${item.title}): restored entry must not prepend an editorial title line`);
        if (EDITORIAL_BOOK_SELF_REF_RE.test(cleanText)) errors.push(`ID ${check.id} (${item.title}): restored entry must not self-reference 'مفاتيح الجنان' or 'الباقيات الصالحات'`);
        if (BULLETED_OUTLINE_RE.test(rawText)) errors.push(`ID ${check.id} (${item.title}): restored entry must not contain bulleted summary outline`);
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
  if (typeof WorshipSchedule.buildPrayerSteps2Rak !== "undefined" || typeof WorshipSchedule.buildPrayerSteps4Rak !== "undefined") {
    errors.push("worship-engine.js must not export buildPrayerSteps2Rak or buildPrayerSteps4Rak after extraction to pages/times-interactions.js");
  }
  const seatedSteps = WorshipStationGuides.buildPrayerSteps2Rak("ما تيسر من القرآن", "سورة التوحيد", true, true);
  for (const step of seatedSteps) {
    if (STANDING_PHRASE_RE.test(step.text || "")) {
      errors.push(`Salat al-Watirah seated step '${step.title}' must not contain standing phrases (${step.text})`);
    }
  }
  const standingSteps = WorshipStationGuides.buildPrayerSteps2Rak("سورة الكافرون", "سورة التوحيد", true);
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
    now: baseDate,
    showShuruq: true
  });
  if (coreStations.length !== 18) {
    errors.push(`buildCoreWorshipStations(showShuruq:true) expected 18 stations, got ${coreStations.length}`);
  }
  const fastingOblig = WorshipSchedule.buildFastingStations(mockPt, { year: 1447, month: 9, day: 10 }, 2, 30);
  const fastingRec = WorshipSchedule.buildFastingStations(mockPt, { year: 1447, month: 7, day: 13 }, 1, 30);
  for (const st of [...coreStations, ...fastingOblig, ...fastingRec]) {
    if (st.steps !== undefined || st.desc !== undefined) {
      errors.push(`Station '${st.id}' in worship-engine.js must omit inline steps and desc`);
    }
    if (!Number.isInteger(st.stepCount) || st.stepCount <= 0) {
      errors.push(`Station '${st.id}' in worship-engine.js must declare positive integer stepCount`);
    }
    const guide = WorshipStationGuides.getStationGuide(st);
    if (!guide || typeof guide.desc !== "string" || !guide.desc.trim()) {
      errors.push(`getStationGuide('${st.id}') must return a non-empty desc`);
    }
    if (!guide || !Array.isArray(guide.steps) || guide.steps.length !== st.stepCount) {
      errors.push(`Station '${st.id}' stepCount (${st.stepCount}) must equal guide.steps.length (${guide?.steps?.length})`);
    }
  }
  const imsakObligGuide = WorshipStationGuides.getStationGuide(fastingOblig.find(s => s.id === "imsak"));
  if (!imsakObligGuide?.desc?.includes("شهر رمضان") || !imsakObligGuide?.steps?.[0]?.text?.includes("صيام شهر رمضان")) {
    errors.push("Obligatory fasting imsak guide must include Ramadan reason and obligatory niyyah");
  }
  const watiraStation = coreStations.find(s => s.id === "watira");
  const watiraGuide = watiraStation ? WorshipStationGuides.getStationGuide(watiraStation) : null;
  if (!watiraStation || !Array.isArray(watiraGuide?.steps) || watiraGuide.steps.length < 3) {
    errors.push("pages/times-interactions.js must provide watira station seated steps");
  } else {
    for (const step of watiraGuide.steps) {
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


await runCli(import.meta.url, validateCatalogIntegrity, { loadDatasets: true });
