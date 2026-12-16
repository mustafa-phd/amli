import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isDirectExecution, readJson, rebuildCatalogManifest, repoPath, walkFiles } from "./lib/load-data.mjs";
import { REQUIRED_CITATION_CHUNK_FILES, REQUIRED_MANIFEST_FILES } from "./check-manifest.mjs";

const SECONDARY_SOURCE_IDS = new Set([
  "bihar_al_anwar",
  "zad_al_maad",
  "tuhfat_al_zair",
  "wasail_al_shia",
  "al_sahifa_al_alawiyya",
  "awalim_al_ulum"
]);
const COMPILER_SOURCE_IDS = new Set(["mafatih_al_jinan", "baqiyat_al_salihat", "mafatih"]);

function getCitationSourceTier(citation, sourceById = null) {
  if (!citation || typeof citation !== "object") return "primary";
  if (citation.source_tier === "primary" || citation.source_tier === "secondary" || citation.source_tier === "compiler") {
    return citation.source_tier;
  }
  const sid = typeof citation.source_id === "string" ? citation.source_id.trim() : "";
  if (sid && sourceById && typeof sourceById.get === "function") {
    const src = sourceById.get(sid);
    if (src && (src.source_tier === "primary" || src.source_tier === "secondary" || src.source_tier === "compiler")) {
      return src.source_tier;
    }
  }
  if (SECONDARY_SOURCE_IDS.has(sid)) return "secondary";
  if (COMPILER_SOURCE_IDS.has(sid) || citation.narrator_specificity === "compiler") return "compiler";
  return "primary";
}

function isSpecificPaginatedCitation(c) {
  return Boolean(c && typeof c === "object" && c.narrator_specificity === "specific" && Number.isInteger(c.page) && c.page >= 1);
}

export function hasPageVerifiedCitation(citations, sourceById = null) {
  if (!Array.isArray(citations) || citations.length === 0) return false;
  return citations.some(c => getCitationSourceTier(c, sourceById) === "primary" && isSpecificPaginatedCitation(c));
}

export function computeVerificationTier(status, citations, isStructuralIntro = false, sourceById = null) {
  if (isStructuralIntro) return "structural_note";
  if (status === "mafatih_only") return "mafatih_only";
  if (status !== "verified") return "pending_review";
  const list = Array.isArray(citations) ? citations.filter(c => c && typeof c === "object") : [];
  if (list.length === 0) return "source_linked";
  const primary = [];
  const secondary = [];
  for (let i = 0; i < list.length; i++) {
    const t = getCitationSourceTier(list[i], sourceById);
    if (t === "primary") primary.push(list[i]);
    else if (t === "secondary") secondary.push(list[i]);
  }
  if (primary.length > 0) {
    if (primary.some(isSpecificPaginatedCitation)) return "page_verified";
    if (primary.some(c => c.narrator_specificity !== "generic_umbrella")) return "source_linked";
    return "umbrella_linked";
  }
  if (secondary.length > 0) {
    return secondary.some(isSpecificPaginatedCitation) ? "secondary_verified" : "secondary_linked";
  }
  return "mafatih_only";
}

function expandCitation(citation, sourceById, idStr, index) {
  const src = sourceById.get(citation?.source_id);
  if (!src) {
    throw new Error(`ID ${idStr} citation[${index}]: unknown source_id ${JSON.stringify(citation?.source_id)}`);
  }

  const expanded = {
    source_id: citation.source_id,
    source_tier: src.source_tier,
    primary_book: src.book_title,
    author: src.author,
    edition: src.edition,
    narrator: citation.narrator,
    narrator_specificity: citation.narrator_specificity,
    section: citation.section
  };

  if (citation.volume !== undefined) {
    expanded.volume = citation.volume;
  }
  if (citation.page !== undefined) {
    expanded.page = citation.page;
  }

  expanded.volume_page = citation.volume_page;
  expanded.note = citation.note;

  return expanded;
}

export function projectCompactCitation(citation) {
  const compact = {
    source_id: citation.source_id,
    narrator: citation.narrator,
    narrator_specificity: citation.narrator_specificity,
    section: citation.section
  };
  if (citation.volume !== undefined) {
    compact.volume = citation.volume;
  }
  if (citation.page !== undefined) {
    compact.page = citation.page;
  }
  compact.volume_page = citation.volume_page;
  compact.note = citation.note;
  return compact;
}

export function syncCitations() {
  const sources = readJson("data/sources_catalog.json");
  const full = readJson("data/mafatih_full.json");
  const index = readJson("data/mafatih_index.json");
  const manifest = readJson("data/catalog_manifest.json");

  const sourceById = new Map(sources.map(src => [src.source_id, src]));
  const indexById = new Map(index.map(item => [item.id, item]));

  const chunkFiles = walkFiles("data/details")
    .filter(rel => /^data\/details\/chunk_\d+\.json$/.test(rel))
    .sort((a, b) => Number(a.match(/chunk_(\d+)/)[1]) - Number(b.match(/chunk_(\d+)/)[1]));

  const chunkDataByNum = new Map();
  const dirtyChunks = new Set();
  for (const rel of chunkFiles) {
    const num = Number(rel.match(/chunk_(\d+)\.json$/)[1]);
    chunkDataByNum.set(num, { rel, data: readJson(rel) });
  }

  let updatedFullCount = 0;
  let updatedChunkRecords = 0;
  let updatedIndexCount = 0;

  const citationChunkMap = new Map();
  for (let i = 0; i < REQUIRED_CITATION_CHUNK_FILES.length; i++) {
    citationChunkMap.set(i, {});
  }

  for (const item of full) {
    const id = item.id;
    const idStr = String(id);
    if (typeof item.verification_status !== "string" || !item.verification_status) {
      throw new Error(`ID ${idStr}: missing verification_status in data/mafatih_full.json`);
    }
    if (!Array.isArray(item.citations)) {
      throw new Error(`ID ${idStr}: data/mafatih_full.json entry missing citations array`);
    }

    const expandedCitations = item.citations.map((c, idx) => expandCitation(c, sourceById, idStr, idx));
    const compactEntry = {
      verification_status: item.verification_status,
      citations: expandedCitations.map(projectCompactCitation)
    };

    const chunkNum = Math.floor(id / 50);
    if (!citationChunkMap.has(chunkNum)) {
      citationChunkMap.set(chunkNum, {});
    }
    citationChunkMap.get(chunkNum)[idStr] = compactEntry;

    const computedTier = computeVerificationTier(
      item.verification_status,
      expandedCitations,
      item.entry_kind === "structural_note",
      sourceById
    );

    const prevTier = item.verification_tier;
    const prevCitationsJson = JSON.stringify(item.citations ?? []);
    const nextCitationsJson = JSON.stringify(expandedCitations);

    if (prevTier !== computedTier || prevCitationsJson !== nextCitationsJson) {
      item.verification_tier = computedTier;
      item.citations = expandedCitations;
      updatedFullCount++;
    }

    const idxItem = indexById.get(id);
    if (idxItem && (idxItem.verification_status !== item.verification_status || idxItem.verification_tier !== computedTier)) {
      idxItem.verification_status = item.verification_status;
      idxItem.verification_tier = computedTier;
      updatedIndexCount++;
    }

    const chunkEntry = chunkDataByNum.get(chunkNum);
    if (!chunkEntry || !chunkEntry.data[idStr]) {
      throw new Error(`ID ${idStr}: missing from data/details/chunk_${chunkNum}.json`);
    }
    const detail = chunkEntry.data[idStr];
    if (JSON.stringify(detail.citations ?? []) !== nextCitationsJson) {
      detail.citations = expandedCitations;
      dirtyChunks.add(chunkNum);
      updatedChunkRecords++;
    }
  }

  if (updatedFullCount > 0) {
    writeFileSync(repoPath("data/mafatih_full.json"), JSON.stringify(full, null, 2) + "\n", "utf8");
  }

  if (updatedIndexCount > 0) {
    writeFileSync(repoPath("data/mafatih_index.json"), JSON.stringify(index), "utf8");
  }

  for (const chunkNum of dirtyChunks) {
    const { rel, data } = chunkDataByNum.get(chunkNum);
    writeFileSync(repoPath(rel), JSON.stringify(data), "utf8");
  }

  mkdirSync(repoPath("data/citations"), { recursive: true });
  let updatedCitationChunks = 0;
  const citationChunkNums = Array.from(citationChunkMap.keys()).sort((a, b) => a - b);
  for (const chunkNum of citationChunkNums) {
    const rel = `data/citations/chunk_${chunkNum}.json`;
    const abs = repoPath(rel);
    const nextRaw = JSON.stringify(citationChunkMap.get(chunkNum));
    const prevRaw = existsSync(abs) ? readFileSync(abs, "utf8") : "";
    if (nextRaw !== prevRaw) {
      writeFileSync(abs, nextRaw, "utf8");
      updatedCitationChunks++;
    }
  }

  const discoveredDetailChunks = chunkFiles.map(rel => rel.slice("data/".length));
  const discoveredCitationChunks = walkFiles("data/citations")
    .filter(rel => /^data\/citations\/chunk_\d+\.json$/.test(rel))
    .map(rel => rel.slice("data/".length))
    .sort((a, b) => Number(a.match(/chunk_(\d+)/)[1]) - Number(b.match(/chunk_(\d+)/)[1]));
  const discoveredChunks = [...discoveredDetailChunks, ...discoveredCitationChunks];
  const { fileCount: manifestFiles, updated: manifestUpdated } = rebuildCatalogManifest({
    manifest,
    requiredFiles: REQUIRED_MANIFEST_FILES,
    discoveredChunks,
    writeIfChanged: true
  });

  return {
    recordCount: full.length,
    updatedFullCount,
    updatedIndexCount,
    updatedChunkRecords,
    dirtyChunkCount: dirtyChunks.size,
    citationChunkCount: citationChunkNums.length,
    updatedCitationChunks,
    manifestFiles,
    manifestUpdated
  };
}

if (isDirectExecution(import.meta.url)) {
  const summary = syncCitations();
  console.log(
    `[SYNC OK] ${summary.recordCount} records checked -> ` +
    `mafatih_full.json (${summary.updatedFullCount} updated), ` +
    `mafatih_index.json (${summary.updatedIndexCount} updated), ` +
    `details chunks (${summary.updatedChunkRecords} records across ${summary.dirtyChunkCount} chunk(s)), ` +
    `citation chunks (${summary.citationChunkCount} total, ${summary.updatedCitationChunks} updated), ` +
    `catalog_manifest.json (${summary.manifestFiles} SHA-256 prefixes${summary.manifestUpdated ? ", updated" : ", unchanged"})`
  );
}
