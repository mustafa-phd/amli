import { existsSync } from "node:fs";
import { INDEX_FIELDS, INDEX_OMITTED_FIELDS, listDataShardChunks, runCli, loadCoreDatasets, readJson, repoPath, walkFiles } from "./lib/load-data.mjs";
import { HOME_INDEX_FIELDS, HOME_INDEX_OMITTED_FIELDS, buildHomeIndex, buildDetailChunks, buildDeedBundles } from "./build-timing-catalog.mjs";
import { classifyWorshipItem } from "../../assets/js/worship-engine.js";

const INDEX_PARITY_FIELDS = INDEX_FIELDS.filter(field => field !== "id");

const CHUNK_STRING_FIELDS = ["arabic_text", "book", "part"];
const CHUNK_OPTIONAL_FIELDS = ["about", "guide", "fadila", "after_ziyarah", "primary_source_note"];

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
  const { full, index, schedule, timing, buckets } = datasets ?? loadCoreDatasets();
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
      if (Math.floor(id / 50) !== num) {
        errors.push(`ID ${idStr}: stored in ${rel} but expected in data/details/chunk_${Math.floor(id / 50)}.json`);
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
        if (!stableEq(item[field], idxItem[field])) {
          errors.push(`ID ${id}: '${field}' diverges between data/mafatih_full.json and data/mafatih_index.json`);
        }
      }
      const expectedRecurrence = typeof item.execution_window?.recurrence === "string" && item.execution_window.recurrence
        ? item.execution_window.recurrence
        : undefined;
      if (idxItem.recurrence !== expectedRecurrence) {
        errors.push(`ID ${id}: hoisted 'recurrence' diverges between data/mafatih_full.json (${JSON.stringify(expectedRecurrence)}) and data/mafatih_index.json (${JSON.stringify(idxItem.recurrence)})`);
      }
      for (const omittedField of INDEX_OMITTED_FIELDS) {
        if (omittedField in idxItem) {
          errors.push(`ID ${id}: omitted field '${omittedField}' must not appear in slim data/mafatih_index.json`);
        }
      }
    }

    // 2. data/details/chunk_*.json parity
    const chunkNum = Math.floor(id / 50);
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
      for (const field of CHUNK_STRING_FIELDS) {
        if ((detail[field] ?? "") !== (item[field] ?? "")) {
          errors.push(`ID ${id}: '${field}' diverges between data/mafatih_full.json and ${chunkRel}`);
        }
      }
      if ("citations" in detail) {
        errors.push(`ID ${id}: duplicated 'citations' must be omitted from ${chunkRel} (stored in data/citations/chunk_${chunkNum}.json)`);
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
      } else if (!stableEq(item.calendar_rules, schedRules)) {
        errors.push(`ID ${id}: calendar_rules (including is_eve/include_eve) diverges between data/mafatih_full.json and data/calendar_schedule.json`);
      }
    } else if (schedRules !== undefined) {
      errors.push(`ID ${id}: present in data/calendar_schedule.json but has no calendar_rules in data/mafatih_full.json`);
    }

    // 4. data/timing_windows.json parity
    const tw = timing[idStr];
    if (!tw) {
      errors.push(`ID ${id}: missing from data/timing_windows.json`);
    } else if (!stableEq(item.execution_window, tw)) {
      errors.push(`ID ${id}: execution_window diverges between data/mafatih_full.json and data/timing_windows.json`);
    }
  }

  for (const idStr of Object.keys(schedule)) {
    if (!fullById.has(Number(idStr))) {
      errors.push(`ID ${idStr}: present in data/calendar_schedule.json but missing from data/mafatih_full.json`);
    }
  }
  for (const idStr of Object.keys(timing)) {
    if (!fullById.has(Number(idStr))) {
      errors.push(`ID ${idStr}: present in data/timing_windows.json but missing from data/mafatih_full.json`);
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
        if (!stableEq(fullItem[field], item[field])) {
          errors.push(`ID ${item.id}: '${field}' diverges between data/mafatih_full.json and data/mafatih_home_index.json`);
        }
      }
      if (item.schedule_mode === "excluded") {
        errors.push(`ID ${item.id}: excluded row must not appear in data/mafatih_home_index.json`);
      } else if (item.execution_window?.recurrence === "anytime" && item.home_section !== "educational_prostration") {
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

  // 6. data/deeds/*.json per-deed static bundle parity (all records)
  const expectedDetailChunks = buildDetailChunks(full);
  const expectedDeedBundles = buildDeedBundles(full, expectedDetailChunks);
  const discoveredDeedFiles = walkFiles("data/deeds").filter(f => f.endsWith(".json"));
  const expectedDeedFileSet = new Set();

  for (const [id, expectedBundle] of expectedDeedBundles.entries()) {
    const rel = `data/deeds/${id}.json`;
    expectedDeedFileSet.add(rel);
    if (!existsSync(repoPath(rel))) {
      errors.push(`ID ${id}: missing per-deed bundle ${rel}`);
      continue;
    }
    const actualBundle = readJson(rel);
    if (!actualBundle || typeof actualBundle !== "object" || Array.isArray(actualBundle)) {
      errors.push(`ID ${id}: ${rel} must be a JSON object`);
      continue;
    }
    const allKeys = new Set([...Object.keys(expectedBundle), ...Object.keys(actualBundle)]);
    for (const key of allKeys) {
      if (!(key in actualBundle)) {
        errors.push(`ID ${id}: missing field '${key}' in ${rel}`);
      } else if (!(key in expectedBundle)) {
        errors.push(`ID ${id}: unexpected extra field '${key}' in ${rel}`);
      } else if (!stableEq(actualBundle[key], expectedBundle[key])) {
        errors.push(`ID ${id}: '${key}' diverges between buildDeedBundles and ${rel}`);
      }
    }
  }

  for (const rel of discoveredDeedFiles) {
    if (!expectedDeedFileSet.has(rel)) {
      errors.push(`Unexpected extra deed bundle file: ${rel}`);
    }
  }

  return {
    name: "parity",
    ok: errors.length === 0,
    errors,
    summary: `${full.length} records verified across index, home_index (${Array.isArray(homeIndex) ? homeIndex.length : 0} rows), ${chunkMap.size} chunks, ${expectedDeedBundles.size} deed bundles, ${scheduledCount} scheduled rules, and timing_windows`
  };
}

await runCli(import.meta.url, validateParity);
