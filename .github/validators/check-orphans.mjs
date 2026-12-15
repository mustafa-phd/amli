import { readdirSync } from "node:fs";
import { HTML_PAGES, runCli, readText, repoPath, walkFiles } from "./lib/load-data.mjs";

// Canonical non-runtime source/schema files intentionally kept under data/
// and excluded from Cloudflare Static Assets deployment via .assetsignore.
export const ALLOWLISTED_SOURCE_DATA_FILES = new Set([
  "data/mafatih_full.json",
  "data/timing_windows.json"
]);

// Staged runtime data files pre-generated in Wave 10 PR A2 ahead of Lane 2 Batch 28
// runtime adoption (deployed to edge, not in .assetsignore).
export const STAGED_RUNTIME_DATA_FILES = new Set(
  Array.from({ length: 15 }, (_, i) => `data/citations/chunk_${i}.json`)
);

export function validateOrphans() {
  const errors = [];

  // 1. Collect all static runtime references to data/* across assets/js/*.js, sw.js, and HTML pages
  const referenced = new Set();
  const scanFiles = [
    ...HTML_PAGES,
    "sw.js",
    ...readdirSync(repoPath("assets/js"))
      .filter(f => f.endsWith(".js"))
      .map(f => `assets/js/${f}`)
  ];

  const dataRefRe = /["'`](?:\.?\/)?(data\/[A-Za-z0-9_./-]+\.json)["'`]/g;
  for (const rel of scanFiles) {
    const text = readText(rel);
    for (const m of text.matchAll(dataRefRe)) {
      referenced.add(m[1]);
    }
  }

  // Extract sw.js DETAIL_CHUNKS explicitly
  const swText = readText("sw.js");
  const detailChunksMatch = swText.match(/const DETAIL_CHUNKS = \[([\s\S]*?)\];/);
  const swDetailChunks = new Set();
  if (detailChunksMatch) {
    for (const m of detailChunksMatch[1].matchAll(/'(?:\.?\/)?(data\/details\/chunk_\d+\.json)'/g)) {
      swDetailChunks.add(m[1]);
      referenced.add(m[1]);
    }
  }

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
      if (!swDetailChunks.has(rel)) {
        errors.push(`Orphaned detail chunk not listed in sw.js DETAIL_CHUNKS: ${rel}`);
      }
      continue;
    }
    if (ALLOWLISTED_SOURCE_DATA_FILES.has(rel) || STAGED_RUNTIME_DATA_FILES.has(rel)) {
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
    summary: `${allDataFiles.length} data/ files checked (${chunkCount} chunks, ${ALLOWLISTED_SOURCE_DATA_FILES.size} allowlisted source files, ${STAGED_RUNTIME_DATA_FILES.size} staged runtime files, 0 orphans)`
  };
}

await runCli(import.meta.url, validateOrphans);
