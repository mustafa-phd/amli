import { HTML_PAGES, runCli, readText, walkFiles } from "./lib/load-data.mjs";

// Canonical non-runtime source/schema files intentionally kept under data/
// and excluded from Cloudflare Static Assets deployment via .assetsignore.
export const ALLOWLISTED_SOURCE_DATA_FILES = new Set([
  "data/mafatih_full.json",
  "data/timing_windows.json"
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

  // Extract sw.js DETAIL_CHUNKS explicitly
  const swText = fileTexts.get("sw.js");
  const detailChunksMatch = swText.match(/const DETAIL_CHUNKS = \[([\s\S]*?)\];/);
  const swDetailChunks = new Set();
  if (detailChunksMatch) {
    for (const m of detailChunksMatch[1].matchAll(/'(?:\.?\/)?(data\/details\/chunk_\d+\.json)'/g)) {
      swDetailChunks.add(m[1]);
      referenced.add(m[1]);
    }
  }

  const provenanceText = fileTexts.get("assets/js/provenance-popover.js");
  const runtimeLoadsShardedCitations = /data\/citations\/chunk_\$\{/.test(provenanceText);
  const amlPageText = fileTexts.get("assets/js/pages/aml.js") || "";
  const themeBootText = fileTexts.get("assets/js/theme-boot.js") || "";
  const runtimeLoadsPerDeedBundles = /data\/deeds\/\$\{/.test(amlPageText) || /data\/deeds\/\$\{/.test(themeBootText);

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
  let citationChunkCount = 0;
  let deedBundleCount = 0;
  for (const rel of allDataFiles) {
    if (/^data\/details\/chunk_\d+\.json$/.test(rel)) {
      chunkCount++;
      if (!swDetailChunks.has(rel)) {
        errors.push(`Orphaned detail chunk not listed in sw.js DETAIL_CHUNKS: ${rel}`);
      }
      continue;
    }
    if (/^data\/citations\/chunk_\d+\.json$/.test(rel)) {
      citationChunkCount++;
      if (!runtimeLoadsShardedCitations) {
        errors.push(`Orphaned citation chunk not loaded by assets/js/provenance-popover.js: ${rel}`);
      }
      continue;
    }
    if (/^data\/deeds\/\d+\.json$/.test(rel)) {
      deedBundleCount++;
      if (!runtimeLoadsPerDeedBundles) {
        errors.push(`Orphaned per-deed bundle not loaded by standalone reader: ${rel}`);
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
    summary: `${allDataFiles.length} data/ files checked (${chunkCount} detail chunks, ${citationChunkCount} citation chunks, ${deedBundleCount} deed bundles, ${ALLOWLISTED_SOURCE_DATA_FILES.size} allowlisted source files, 0 orphans)`
  };
}

await runCli(import.meta.url, validateOrphans);
