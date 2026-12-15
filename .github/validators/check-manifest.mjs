import { existsSync } from "node:fs";
import { runCli, readJson, repoPath, sha256Prefix32, walkFiles } from "./lib/load-data.mjs";

export const REQUIRED_DETAIL_CHUNK_FILES = Array.from(
  { length: 15 },
  (_, i) => `details/chunk_${i}.json`
);

export const REQUIRED_CITATION_CHUNK_FILES = Array.from(
  { length: 15 },
  (_, i) => `citations/chunk_${i}.json`
);

export const REQUIRED_MANIFEST_FILES = [
  "mafatih_index.json",
  "mafatih_home_index.json",
  "calendar_schedule.json",
  "hijri_day_buckets.json",
  "sources_catalog.json",
  "citations_by_id.json",
  "cities.json",
  "hijri_months.json",
  ...REQUIRED_DETAIL_CHUNK_FILES,
  ...REQUIRED_CITATION_CHUNK_FILES
];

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

  const discoveredDetailChunks = walkFiles("data/details")
    .filter(rel => /^data\/details\/chunk_\d+\.json$/.test(rel))
    .map(rel => rel.slice("data/".length));
  const discoveredCitationChunks = walkFiles("data/citations")
    .filter(rel => /^data\/citations\/chunk_\d+\.json$/.test(rel))
    .map(rel => rel.slice("data/".length));
  const requiredFiles = Array.from(new Set([...REQUIRED_MANIFEST_FILES, ...discoveredDetailChunks, ...discoveredCitationChunks]));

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

await runCli(import.meta.url, validateManifest);
